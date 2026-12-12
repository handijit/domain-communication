import { zonedTimeToInstant } from "@handijitcom/date";
import { compareTr } from "@handijitcom/tr";
import {
  canMoveCampaign,
  commercialFooter,
  HOLD_REASONS,
  planCampaign,
  reachableChannels,
  RECIPIENT_STATUSES,
  sendsOn,
  validateCampaignInput,
} from "@handijitcom/domain-communication";
import type {
  Audience,
  Campaign,
  CampaignId,
  CampaignInput,
  CampaignPlanDay,
  CampaignRunResult,
  CampaignStatus,
  Channel,
  CommunicationApi,
  Recipient,
  RecipientStatus,
  SendOutcome,
} from "@handijitcom/domain-communication";
import type { SqlValue } from "@handijitcom/data/sqlite";

import type { Context } from "./context";
import type { CampaignRecipientRow, CampaignRow } from "./rows";
import { toCampaign, toCampaignRecipient } from "./rows";
import type { Delivery } from "./sending";
import { templateGap, variantsOf } from "./templates";

const SELECT = "SELECT * FROM communication_campaign";

type CampaignApi = Pick<
  CommunicationApi,
  | "saveCampaign"
  | "getCampaign"
  | "listCampaigns"
  | "startCampaign"
  | "pauseCampaign"
  | "resumeCampaign"
  | "cancelCampaign"
  | "adoptCampaign"
  | "runCampaigns"
  | "campaignRecipients"
  | "campaignPlan"
>;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

/** A text to sort by: a missing one after every given one, then in Turkish order. */
const sortKey = (value: string | undefined) => ({
  missing: value === undefined ? 1 : 0,
  text: value ?? "",
});

/**
 * A list's members (in Turkish name order) in the campaign's order: by region, then address,
 * then name for `region`; with `sameAddressSameDay` the people of one address (its key) one
 * after another, where the first of them stands. Someone without an address key stands alone.
 */
const inCampaignOrder = (
  members: readonly Recipient[],
  campaign: Pick<Campaign, "orderBy" | "sameAddressSameDay">
): Recipient[] => {
  let list = [...members];
  if (campaign.orderBy === "region")
    list = list
      .map((member, index) => ({
        member,
        index,
        region: sortKey(member.region),
        address: sortKey(member.addressKey),
      }))
      .sort(
        (a, b) =>
          a.region.missing - b.region.missing ||
          compareTr(a.region.text, b.region.text) ||
          a.address.missing - b.address.missing ||
          compareTr(a.address.text, b.address.text) ||
          a.index - b.index
      )
      .map(({ member }) => member);
  if (!campaign.sameAddressSameDay) return list;
  const groups = new Map<string, Recipient[]>();
  const runs: Recipient[][] = [];
  for (const member of list) {
    const key = member.addressKey;
    const group = key === undefined ? undefined : groups.get(key);
    if (group !== undefined) group.push(member);
    else {
      const run = [member];
      if (key !== undefined) groups.set(key, run);
      runs.push(run);
    }
  }
  return runs.flat();
};

/** The sizes of the runs of one address key in a list in sending order (none: a run of one). */
const runsOf = (keys: readonly (string | null | undefined)[]): number[] => {
  const sizes: number[] = [];
  let last: string | null = null;
  for (const key of keys) {
    const value = key ?? null;
    if (value !== null && value === last)
      sizes[sizes.length - 1] = (sizes[sizes.length - 1] as number) + 1;
    else sizes.push(1);
    last = value;
  }
  return sizes;
};

const createCampaigns = (
  context: Context,
  resolve: (audience: Audience) => Recipient[],
  readAudience: (id: string) => Audience,
  deliver: (delivery: Delivery) => SendOutcome
): CampaignApi => {
  const { tx, stores, fail, invalid, texts, data } = context;

  const countsOf = (id: string): Record<RecipientStatus, number> => {
    const counts = Object.fromEntries(
      RECIPIENT_STATUSES.map((status) => [status, 0])
    ) as Record<RecipientStatus, number>;
    for (const row of context.all<{ status: RecipientStatus; n: number }>(
      "SELECT status, COUNT(*) AS n FROM communication_campaign_recipient WHERE campaign_id = ? AND deleted_at IS NULL GROUP BY status",
      id
    ))
      counts[row.status] = row.n;
    return counts;
  };

  /**
   * Moves the campaign's optimistic lock after its recipients changed (a run sent or left out
   * someone, an adoption took them over): a screen that read the campaign before must read it
   * again before it pauses, resumes or cancels it.
   */
  const recipientsChanged = (id: CampaignId): void => {
    const row = context.get<{ version: number; recipients_version: number }>(
      "SELECT version, recipients_version FROM communication_campaign WHERE id = ?",
      id
    ) as { version: number; recipients_version: number };
    stores.campaign.update(id, row.version, {
      recipients_version: row.recipients_version + 1,
    });
  };

  const read = (id: string): Campaign => {
    const row = context.get<CampaignRow>(
      `${SELECT} WHERE id = ? AND deleted_at IS NULL`,
      id
    );
    return row === undefined
      ? fail("campaignNotFound")
      : toCampaign(row, countsOf(row.id));
  };

  /**
   * A campaign this installation may change. Its rows merge `owner-node` (data contract §11.5):
   * a draft belongs to the installation that made it and a started campaign to the one that
   * sends it, since another's change would be refused at sync. Two installations starting one
   * draft before a sync would each freeze the list and each send it all. Elsewhere the change
   * is refused (`campaignNotOwner`); a draft without an owner (saved before drafts had one)
   * is anyone's until it starts. The refusal suggests `adoptCampaign` only when the program
   * gives the `renewal` port: without it every adoption is refused (`campaignAdoptUnsupported`).
   */
  const owned = (campaign: Campaign): Campaign =>
    campaign.ownerNode !== null && campaign.ownerNode !== data.nodeId
      ? fail("campaignNotOwner", {
          devral: context.options.renewal === undefined ? "" : texts.adoptHint,
        })
      : campaign;

  /**
   * Refuses to start or resume a campaign whose commercial template has an active variant on
   * one of its channels without the sender's line (`senderMissing`): every recipient on that
   * channel would be held, a gap of the company's settings, not of one person.
   */
  const senderReady = (campaign: Campaign): void => {
    const commercial = new Set(
      context
        .all<{ channel: Channel }>(
          "SELECT DISTINCT channel FROM communication_template WHERE code = ? AND kind = 'commercial' AND is_active = 1 AND deleted_at IS NULL",
          campaign.templateCode
        )
        .map((row) => row.channel)
    );
    const missing = campaign.channels.find(
      (channel) =>
        commercial.has(channel) &&
        commercialFooter(context.options.senderProfile, channel) === null
    );
    if (missing !== undefined)
      fail("senderMissing", { channel: texts.channels[missing] });
  };

  /**
   * Refuses to start or resume a campaign when someone on its list (the members about to be
   * frozen, or the recipients still waiting) is reachable on its channels but has no active
   * template of its message there, in their language or `tr` (`templateMissing`): the campaign
   * would hold at them, a gap of the company's templates, not of one person.
   */
  const templatesReady = (
    campaign: Campaign,
    people: readonly Pick<Recipient, "name" | "phone" | "email" | "locale">[]
  ): void => {
    const { active } = variantsOf(context, campaign.templateCode);
    const gaps = people.filter((person) =>
      templateGap(active, person, campaign.channels)
    );
    const first = gaps[0];
    if (first !== undefined)
      fail("templateMissing", {
        code: campaign.templateCode,
        count: gaps.length,
        name: first.name === "" ? "?" : first.name,
        channels: reachableChannels(first, campaign.channels)
          .map((channel) => texts.channels[channel])
          .join(", "),
      });
  };

  const saveCampaign = (input: CampaignInput): Campaign =>
    tx(() => {
      const fields = validateCampaignInput(input, texts);
      if (
        fields.templateCode === undefined &&
        context.get(
          "SELECT 1 FROM communication_template WHERE code = ? AND deleted_at IS NULL",
          input.templateCode
        ) === undefined
      )
        fields.templateCode = texts.errors.templateNotFound;
      invalid(fields);
      readAudience(input.audienceId);
      const values = {
        name: input.name.trim(),
        template_code: input.templateCode,
        audience_id: input.audienceId,
        channels: [...(input.channels ?? ["sms"])],
        daily_cap: input.dailyCap,
        send_after: clean(input.sendAfter),
        business_days_only: input.businessDaysOnly ?? false,
        recipient_order: input.orderBy ?? "name",
        same_address_same_day: input.sameAddressSameDay ?? false,
        data: { ...(input.data ?? {}) },
        note: clean(input.note),
      };
      if (input.id === undefined)
        return read(
          stores.campaign.insert({
            ...values,
            status: "draft",
            started_at: null,
            finished_at: null,
            owner_node: data.nodeId,
          }).id as string
        );
      const current = owned(read(input.id));
      if (current.status !== "draft") fail("campaignNotDraft");
      stores.campaign.update(input.id, input.version as number, values);
      return read(input.id);
    });

  const listCampaigns: CampaignApi["listCampaigns"] = (query = {}) => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    if (query.status !== undefined) {
      where.push("status = ?");
      params.push(query.status);
    }
    return context
      .all<CampaignRow>(
        `${SELECT} WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC`,
        ...params
      )
      .map((row) => toCampaign(row, countsOf(row.id)));
  };

  /** Moves a campaign to another state, as `CAMPAIGN_TRANSITIONS` allows, on its owner only. */
  const move = (
    id: CampaignId,
    version: number,
    to: CampaignStatus,
    patch: Readonly<Record<string, unknown>> = {}
  ): Campaign => {
    const current = owned(read(id));
    if (!canMoveCampaign(current.status, to))
      fail("campaignState", {
        status: texts.campaignStatuses[current.status],
      });
    stores.campaign.update(id, version, { status: to, ...patch });
    return read(id);
  };

  const startCampaign = (id: CampaignId, version: number): Campaign =>
    tx(() => {
      const current = owned(read(id));
      if (current.status !== "draft") fail("campaignNotDraft");
      senderReady(current);
      const members = inCampaignOrder(
        resolve(readAudience(current.audienceId)),
        current
      );
      if (members.length === 0) fail("audienceEmpty");
      templatesReady(current, members);
      members.forEach((member, index) => {
        stores.campaignRecipient.insert({
          campaign_id: id,
          sequence: index + 1,
          party_type: member.partyId === null ? null : member.partyType,
          party_id: member.partyType === null ? null : member.partyId,
          name: member.name,
          phone: member.phone,
          email: member.email,
          recipient_type: member.recipientType,
          locale: member.locale,
          data: { ...member.data },
          status: "pending",
          submitted_on: null,
          send_id: null,
          reason: null,
          owner_node: data.nodeId,
          region: member.region ?? null,
          address_key: member.addressKey ?? null,
        });
      });
      return move(id, version, "running", {
        started_at: context.now(),
        owner_node: data.nodeId,
      });
    });

  const pauseCampaign = (id: CampaignId, version: number): Campaign =>
    tx(() => move(id, version, "paused"));

  const resumeCampaign = (id: CampaignId, version: number): Campaign =>
    tx(() => {
      const current = owned(read(id));
      // Only a paused campaign resumes: a draft starts (`startCampaign` freezes its list).
      if (current.status !== "paused")
        fail("campaignState", {
          status: texts.campaignStatuses[current.status],
        });
      senderReady(current);
      templatesReady(
        current,
        context.all<Pick<Recipient, "name" | "phone" | "email" | "locale">>(
          "SELECT name, phone, email, locale FROM communication_campaign_recipient WHERE campaign_id = ? AND status = 'pending' AND deleted_at IS NULL ORDER BY sequence",
          id
        )
      );
      return move(id, version, "running");
    });

  const cancelCampaign = (id: CampaignId, version: number): Campaign =>
    tx(() => move(id, version, "cancelled", { finished_at: context.now() }));

  /**
   * Takes over a campaign of the node this file replaced (a restored paired file, §12.3): it and
   * its waiting recipients become this node's, and a running one is paused for a look first.
   * Only a restored file takes over, only its own previous node's campaigns, and only when that
   * installation no longer runs: any other owner, the node a branch copy came from, or an
   * original that still runs may still be sending it, and sync's `owner-node` rule is to accept
   * that one change of owner from such a restored node alone (data's BACKLOG). And only once
   * the peer's full image is in: before it, the recipients sent after the backup look waiting
   * and the opt-outs given since are missing, so resuming would send again or to someone who
   * refused.
   */
  const adoptCampaign = (id: CampaignId, version: number): Campaign =>
    tx(() => {
      const current = read(id);
      if (current.ownerNode === null || current.ownerNode === data.nodeId)
        return current;
      if (context.options.renewal === undefined)
        return fail("campaignAdoptUnsupported");
      const renewal = context.options.renewal();
      if (
        renewal === null ||
        renewal.origin !== "restored" ||
        renewal.previousNodeId !== current.ownerNode
      )
        return fail("campaignNotAdoptable");
      if (renewal.previousNodeRetired !== true)
        fail("campaignPreviousNodeLive");
      if (!renewal.fullImageApplied) fail("campaignAdoptTooEarly");
      if (current.status === "done" || current.status === "cancelled")
        fail("campaignState", {
          status: texts.campaignStatuses[current.status],
        });
      stores.campaign.update(id, version, {
        owner_node: data.nodeId,
        ...(current.status === "running" ? { status: "paused" } : {}),
      });
      for (const row of context.all<CampaignRecipientRow>(
        "SELECT * FROM communication_campaign_recipient WHERE campaign_id = ? AND status = 'pending' AND deleted_at IS NULL ORDER BY sequence",
        id
      ))
        stores.campaignRecipient.update(row.id, row.version, {
          owner_node: data.nodeId,
        });
      // Its messages still queued in the old node's outbox go from here now.
      for (const row of context.all<{ id: string; version: number }>(
        "SELECT id, version FROM communication_send WHERE campaign_id = ? AND status = 'queued' AND deleted_at IS NULL",
        id
      ))
        stores.send.update(row.id, row.version, { owner_node: data.nodeId });
      recipientsChanged(id);
      return read(id);
    });

  const recipientOf = (row: CampaignRecipientRow): Recipient => ({
    partyType: row.party_type,
    partyId: row.party_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    recipientType: row.recipient_type,
    locale: row.locale,
    data: JSON.parse(row.data) as Record<string, unknown>,
  });

  /** Sends one campaign's due recipients; answers what it did. */
  const runOne = (
    campaign: Campaign,
    today: string,
    result: CampaignRunResult
  ): void => {
    if (!sendsOn(today, campaign.businessDaysOnly)) return;
    if (
      campaign.sendAfter !== null &&
      Date.parse(context.now()) <
        zonedTimeToInstant(today, campaign.sendAfter, {
          timeZone: context.timeZone,
        })
    )
      return;
    const sentToday = (
      context.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM communication_campaign_recipient WHERE campaign_id = ? AND submitted_on = ? AND deleted_at IS NULL",
        campaign.id,
        today
      ) as { n: number }
    ).n;
    let room = campaign.dailyCap - sentToday;
    let touched = false;
    let held = false;
    // With `sameAddressSameDay`: the addresses this run let in (checked at their first person),
    // and how many wait at each address, read once in one query: this run sends only the people
    // of an address it let in (or of none), so an address not yet let in keeps its count. One
    // count per address read in the loop would scan the campaign's pending rows each time.
    const admitted = new Set<string>();
    const waitingAt = new Map<string, number>(
      campaign.sameAddressSameDay
        ? context
            .all<{ address_key: string; n: number }>(
              "SELECT address_key, COUNT(*) AS n FROM communication_campaign_recipient WHERE campaign_id = ? AND status = 'pending' AND deleted_at IS NULL AND address_key IS NOT NULL GROUP BY address_key",
              campaign.id
            )
            .map((row) => [row.address_key, row.n])
        : []
    );
    let waits = false;
    while (room > 0 && !held && !waits) {
      const batch = context.all<CampaignRecipientRow>(
        "SELECT * FROM communication_campaign_recipient WHERE campaign_id = ? AND status = 'pending' AND deleted_at IS NULL ORDER BY sequence LIMIT ?",
        campaign.id,
        room
      );
      if (batch.length === 0) break;
      for (const row of batch) {
        // The people of one address go on one day: an address that does not fit in what is left
        // of today waits for tomorrow, unless it alone is more than a day's capacity.
        if (
          campaign.sameAddressSameDay &&
          row.address_key !== null &&
          !admitted.has(row.address_key)
        ) {
          // A waiting row's address is among those counted at the start of the run.
          const waiting = waitingAt.get(row.address_key) as number;
          if (waiting > room && waiting <= campaign.dailyCap) {
            waits = true;
            break;
          }
          admitted.add(row.address_key);
        }
        const outcome = deliver({
          recipient: recipientOf(row),
          templateCode: campaign.templateCode,
          channels: campaign.channels,
          data: campaign.data,
          key: `campaign:${campaign.id}:${row.sequence}`,
          sourceType: null,
          sourceId: null,
          campaignId: campaign.id,
        });
        // A gap of the company's (`HOLD_REASONS`: the sender's line, a template for this
        // person's channel and language, a field of the campaign's own data, a template that
        // cannot be written) would leave out everyone after this person alike: the recipient
        // stays pending and the campaign waits where it is (`held`, with why) until it is filled.
        if (
          outcome.status === "skipped" &&
          (HOLD_REASONS as readonly string[]).includes(outcome.reason)
        ) {
          held = true;
          result.held.push(campaign.id);
          result.problems.push({
            campaignId: campaign.id,
            reason: outcome.reason,
            message: outcome.detail,
          });
          break;
        }
        touched = true;
        if (outcome.status === "submitted") {
          room -= 1;
          result.submitted += 1;
          stores.campaignRecipient.update(row.id, row.version, {
            status: "submitted",
            submitted_on: today,
            send_id: outcome.send.id,
          });
        } else {
          result.skipped += 1;
          stores.campaignRecipient.update(row.id, row.version, {
            status: "skipped",
            reason: outcome.detail,
          });
        }
      }
    }
    if (touched) {
      result.campaigns.push(campaign.id);
      recipientsChanged(campaign.id);
    }
    if (countsOf(campaign.id).pending === 0) {
      move(campaign.id, read(campaign.id).version, "done", {
        finished_at: context.now(),
      });
      result.finished.push(campaign.id);
      context.emit({ type: "campaign-finished", campaignId: campaign.id });
    }
  };

  const runCampaigns = (): CampaignRunResult => {
    const result: CampaignRunResult = {
      campaigns: [],
      submitted: 0,
      skipped: 0,
      finished: [],
      held: [],
      problems: [],
    };
    const ids = context
      .all<{ id: CampaignId }>(
        "SELECT id FROM communication_campaign WHERE status = 'running' AND owner_node = ? AND deleted_at IS NULL ORDER BY started_at, id",
        data.nodeId
      )
      .map((row) => row.id);
    // One transaction per campaign: a failure leaves the others' sends in place.
    for (const id of ids) tx(() => runOne(read(id), context.today(), result));
    return result;
  };

  const campaignRecipients: CampaignApi["campaignRecipients"] = (
    id,
    query = {}
  ) => {
    read(id);
    const where = ["campaign_id = ?", "deleted_at IS NULL"];
    const params: SqlValue[] = [id];
    if (query.status !== undefined) {
      where.push("status = ?");
      params.push(query.status);
    }
    const { offset, limit } = context.page(query);
    const clause = where.join(" AND ");
    return {
      rows: context
        .all<CampaignRecipientRow>(
          `SELECT * FROM communication_campaign_recipient WHERE ${clause} ORDER BY sequence LIMIT ? OFFSET ?`,
          ...params,
          limit,
          offset
        )
        .map(toCampaignRecipient),
      total: (
        context.get<{ n: number }>(
          `SELECT COUNT(*) AS n FROM communication_campaign_recipient WHERE ${clause}`,
          ...params
        ) as { n: number }
      ).n,
    };
  };

  const campaignPlan = (id: CampaignId): CampaignPlanDay[] => {
    const campaign = read(id);
    const today = context.today();
    const finished =
      campaign.status === "cancelled" || campaign.status === "done";
    const members =
      !finished && campaign.status === "draft"
        ? inCampaignOrder(resolve(readAudience(campaign.audienceId)), campaign)
        : null;
    const pending = finished
      ? 0
      : members !== null
        ? members.length
        : campaign.counts.pending;
    const groups =
      !campaign.sameAddressSameDay || pending === 0
        ? undefined
        : runsOf(
            members !== null
              ? members.map((member) => member.addressKey)
              : context
                  .all<{ address_key: string | null }>(
                    "SELECT address_key FROM communication_campaign_recipient WHERE campaign_id = ? AND status = 'pending' AND deleted_at IS NULL ORDER BY sequence",
                    id
                  )
                  .map((row) => row.address_key)
          );
    const sentToday = (
      context.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM communication_campaign_recipient WHERE campaign_id = ? AND submitted_on = ? AND deleted_at IS NULL",
        id,
        today
      ) as { n: number }
    ).n;
    return planCampaign({
      pending,
      dailyCap: campaign.dailyCap,
      from: today,
      sentToday,
      businessDaysOnly: campaign.businessDaysOnly,
      ...(groups === undefined ? {} : { groups }),
    });
  };

  return {
    saveCampaign,
    getCampaign: read,
    listCampaigns,
    startCampaign,
    pauseCampaign,
    resumeCampaign,
    cancelCampaign,
    adoptCampaign,
    runCampaigns,
    campaignRecipients,
    campaignPlan,
  };
};

export { createCampaigns };
export type { CampaignApi };
