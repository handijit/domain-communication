import { divideRounded } from "@handijitcom/decimal";
import { addDays } from "@handijitcom/date";
import { foldTurkish, normalizePhone } from "@handijitcom/tr";
import { isBusinessDay } from "@handijitcom/tr-codes";

import type {
  CampaignPlanDay,
  CampaignStatus,
  Channel,
  Recipient,
  RecipientInput,
  SatisfactionSummary,
} from "../types/model";
import {
  PARTY_CONTACT,
  CHANNELS,
  DEFAULT_LOW_SCORE,
  SCORE_RANGE,
} from "./constants";

/** The address of a recipient on a channel: the phone for SMS and WhatsApp, else the e-mail. */
const addressOf = (
  recipient: Pick<Recipient, "phone" | "email">,
  channel: Channel
): string | null => (channel === "email" ? recipient.email : recipient.phone);

/** The channels of `channels` the recipient has an address on, in the same order. */
const reachableChannels = (
  recipient: Pick<Recipient, "phone" | "email">,
  channels: readonly Channel[]
): Channel[] =>
  channels.filter((channel) => (addressOf(recipient, channel) ?? "") !== "");

/** Every channel, SMS first: the order a one-off send tries them in. */
const DEFAULT_CHANNELS: readonly Channel[] = CHANNELS;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

/**
 * An address key as campaigns compare it: Turkish-folded, spaces collapsed ("Atatürk Cad.  5"
 * and "ataturk cad. 5" are one address). Null for none.
 */
const foldAddressKey = (value: string | null | undefined): string | null => {
  const trimmed = clean(value);
  return trimmed === null ? null : foldTurkish(trimmed).replace(/\s+/g, " ");
};

/**
 * A recipient as the service uses it, from the caller's input and (for a `party.contact` party)
 * the contact: the caller's values first. The phone is kept in E.164 (`+905321234567`, data
 * contract §6); one `@handijitcom/tr`'s `normalizePhone` cannot read counts as none. A recipient is a consumer (`BIREYSEL`) in İYS's terms
 * unless the caller says it is a merchant (`TACIR`): the consent register keeps a consent per address,
 * channel and recipient type, so the type follows the consent the business recorded, not a guess
 * from the contact's card. A region and an address key are kept only when given (the key
 * folded: Turkish lower case without marks, spaces collapsed).
 */
const resolveRecipient = (
  input: RecipientInput,
  contact: { name: string; phone: string; email: string } | null
): Recipient => {
  const region = clean(input.region);
  const addressKey = foldAddressKey(input.addressKey);
  return {
    partyType: clean(input.partyType),
    partyId: clean(input.partyId),
    name: clean(input.name) ?? clean(contact?.name) ?? "",
    phone: normalizePhone(clean(input.phone) ?? clean(contact?.phone)) ?? null,
    email: clean(input.email) ?? clean(contact?.email),
    recipientType: input.recipientType ?? "BIREYSEL",
    locale: clean(input.locale) ?? "tr",
    data: input.data ?? {},
    ...(region === null ? {} : { region }),
    ...(addressKey === null ? {} : { addressKey }),
  };
};

/** Whether a recipient input names a `@handijitcom/domain-party` contact. */
const isPartyContact = (input: RecipientInput): boolean =>
  input.partyType === PARTY_CONTACT && clean(input.partyId) !== null;

/** Whether a score is low enough to open a task. */
const isLowScore = (score: number, lowScore = DEFAULT_LOW_SCORE): boolean =>
  score <= lowScore;

/**
 * Counts scores: how many, their mean times 100 (rounded half away from zero, the data
 * contract's rule, by `@handijitcom/decimal`), how many of each score and how many low ones.
 */
const summarizeScores = (
  scores: readonly number[],
  lowScore = DEFAULT_LOW_SCORE
): SatisfactionSummary => {
  const distribution = Array.from(
    { length: SCORE_RANGE.max - SCORE_RANGE.min + 1 },
    () => 0
  );
  let total = 0;
  let low = 0;
  for (const score of scores) {
    distribution[score - SCORE_RANGE.min] =
      (distribution[score - SCORE_RANGE.min] as number) + 1;
    total += score;
    if (isLowScore(score, lowScore)) low += 1;
  }
  return {
    count: scores.length,
    averageHundredths:
      scores.length === 0
        ? null
        : Number(divideRounded(BigInt(total) * 100n, BigInt(scores.length))),
    distribution,
    low,
  };
};

/** The campaign transitions a user may make, from each state. */
const CAMPAIGN_TRANSITIONS: Readonly<
  Record<CampaignStatus, readonly CampaignStatus[]>
> = {
  draft: ["running", "cancelled"],
  running: ["paused", "cancelled", "done"],
  paused: ["running", "cancelled"],
  done: [],
  cancelled: [],
};

/** Whether a campaign may go from one state to another. */
const canMoveCampaign = (from: CampaignStatus, to: CampaignStatus): boolean =>
  CAMPAIGN_TRANSITIONS[from].includes(to);

/**
 * Whether a campaign sends on a day: every day, or only business days by `@handijitcom/tr-codes`'
 * calendar. A day past that calendar's coverage counts as a business day (the calendar cannot
 * say otherwise; the program shows the plan, and a newer tr-codes covers it).
 */
const sendsOn = (date: string, businessDaysOnly: boolean): boolean => {
  if (!businessDaysOnly) return true;
  try {
    return isBusinessDay(date);
  } catch (error) {
    if (error instanceof RangeError) return true;
    throw error;
  }
};

/**
 * The days a campaign's remaining recipients go on, from `from` (the company's today): a
 * capacity's worth a day, the part of today's capacity already used taken off. With `groups`
 * (the waiting people in sending order as runs of one address, each run's size; they add up to
 * `pending`), a run goes on one day: one that does not fit in what is left of a day waits for
 * the next, unless it alone is larger than `dailyCap`, which goes on as it fits, as
 * `runCampaigns` sends it.
 */
const planCampaign = (input: {
  pending: number;
  dailyCap: number;
  from: string;
  sentToday: number;
  businessDaysOnly: boolean;
  groups?: readonly number[];
}): CampaignPlanDay[] => {
  const days: CampaignPlanDay[] = [];
  const runs = [...(input.groups ?? [input.pending])].filter(
    (size) => size > 0
  );
  // Without groups the whole list is one run that may split over days.
  const splits = (size: number): boolean =>
    input.groups === undefined || size > input.dailyCap;
  let index = 0;
  let date = input.from;
  let first = true;
  while (index < runs.length) {
    if (sendsOn(date, input.businessDaysOnly)) {
      let room = first
        ? Math.max(0, input.dailyCap - input.sentToday)
        : input.dailyCap;
      let count = 0;
      while (index < runs.length && room > 0) {
        const size = runs[index] as number;
        if (size <= room) {
          count += size;
          room -= size;
          index += 1;
        } else if (splits(size)) {
          count += room;
          runs[index] = size - room;
          room = 0;
        } else break;
      }
      if (count > 0) days.push({ date, count });
    }
    first = false;
    date = addDays(date, 1);
  }
  return days;
};

export {
  addressOf,
  CAMPAIGN_TRANSITIONS,
  canMoveCampaign,
  DEFAULT_CHANNELS,
  isPartyContact,
  isLowScore,
  planCampaign,
  reachableChannels,
  resolveRecipient,
  sendsOn,
  summarizeScores,
};
