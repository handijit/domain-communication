import { divideRounded } from "@handijitcom/decimal";
import { normalizePhone } from "@handijitcom/tr";

import type {
  Channel,
  Recipient,
  RecipientInput,
  SatisfactionSummary,
} from "../types/model";
import { PARTY_CONTACT, DEFAULT_LOW_SCORE, SCORE_RANGE } from "./constants";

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

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

/**
 * A recipient as the service uses it, from the caller's input and (for a `party.contact` party)
 * the contact: the caller's values first. The phone is kept in E.164 (`+905321234567`, data
 * contract §6); one `@handijitcom/tr`'s `normalizePhone` cannot read counts as none.
 */
const resolveRecipient = (
  input: RecipientInput,
  contact: { name: string; phone: string; email: string } | null
): Recipient => ({
  partyType: clean(input.partyType),
  partyId: clean(input.partyId),
  name: clean(input.name) ?? clean(contact?.name) ?? "",
  phone: normalizePhone(clean(input.phone) ?? clean(contact?.phone)) ?? null,
  email: clean(input.email) ?? clean(contact?.email),
  locale: clean(input.locale) ?? "tr",
  data: input.data ?? {},
});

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

export {
  addressOf,
  isPartyContact,
  isLowScore,
  reachableChannels,
  resolveRecipient,
  summarizeScores,
};
