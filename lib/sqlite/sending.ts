import { fillText, messageOf } from "@handijitcom/app-kit";
import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  addressOf,
  commercialFooter,
  composeMessage,
  DEFAULT_CHANNELS,
  LIMITS,
  reachableChannels,
  withFooter,
} from "@handijitcom/domain-communication";
import type {
  CampaignId,
  Channel,
  CommunicationApi,
  DispatchResult,
  OutboundMessage,
  OutboundResult,
  OutboxStatus,
  OutgoingMessage,
  QueuedWhatsapp,
  Recipient,
  RecipientInput,
  RecipientType,
  SendId,
  SendInput,
  SendOutcome,
  SendRecord,
  SendResult,
  SkipReason,
  Template,
  TriggerId,
} from "@handijitcom/domain-communication";
import { normalizePhone } from "@handijitcom/tr";

import type { Context } from "./context";
import type { SendRow } from "./rows";
import { toSend } from "./rows";
import type { VariantLookup } from "./templates";

/** One recipient's message from a template, with what asked for it. */
type Delivery = {
  recipient: Recipient;
  templateCode: string;
  channels: readonly Channel[];
  data: Readonly<Record<string, unknown>>;
  /** The piece of work's key; the recipient's key is added to it. */
  key: string;
  sourceType: string | null;
  sourceId: string | null;
  /** An explicit validity (ISO 8601 UTC), over the trigger's and the template's hours. */
  validUntil?: string | null;
  /** Hours of validity that override the template's (a trigger's). */
  validHours?: number | null;
  triggerId?: TriggerId | null;
  campaignId?: CampaignId | null;
};

/** What a message is written to the outbox with. */
type QueueInput = {
  key: string;
  channel: Channel;
  to: string;
  recipientType: RecipientType;
  partyType: string | null;
  partyId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  subject: string | null;
  text: string;
  html: string | null;
  whatsapp: QueuedWhatsapp | null;
  commercial: boolean;
  validUntil: string | null;
  template: Template | null;
  triggerId: TriggerId | null;
  campaignId: CampaignId | null;
};

type SendingApi = Pick<
  CommunicationApi,
  "send" | "getMessage" | "listOutbox" | "cancelMessage" | "dispatchOutbox"
> & {
  /**
   * The outbound port `@handijitcom/domain-reminder` declares (`ReminderSender`): a message
   * composed elsewhere is written to the outbox and lands in the person's card.
   */
  outbound: { send: (message: OutboundMessage) => OutboundResult };
};

/** A WhatsApp body's parameters as the outbox keeps them: positional or named, copied. */
const paramsOf = (
  body: readonly string[] | Readonly<Record<string, string>> | undefined
): string[] | Record<string, string> =>
  body === undefined
    ? []
    : Array.isArray(body)
      ? [...(body as readonly string[])]
      : { ...(body as Readonly<Record<string, string>>) };

const HOUR_MS = 3_600_000;
/** The messages one `dispatchOutbox` takes by default. */
const DISPATCH_LIMIT = 100;

const createSending = (
  context: Context,
  variant: VariantLookup
): SendingApi & { deliver: (delivery: Delivery) => SendOutcome } => {
  const { texts, stores, data } = context;

  const sendByKey = (key: string): SendRecord | null => {
    const row = context.get<SendRow>(
      "SELECT * FROM communication_send WHERE idempotency_key = ? AND deleted_at IS NULL",
      key
    );
    return row === undefined ? null : toSend(row);
  };

  const skipped = (
    recipient: Recipient,
    reason: SkipReason,
    values: Readonly<Record<string, string>>
  ): SendOutcome => ({
    status: "skipped",
    reason,
    detail: fillText(texts.skip[reason], {
      name: recipient.name === "" ? "?" : recipient.name,
      ...values,
    }),
    recipient,
  });

  const channelNames = (channels: readonly Channel[]): string =>
    channels.map((channel) => texts.channels[channel]).join(", ");

  /** The validity of a message: the explicit instant, else now plus the hours. */
  const validity = (delivery: Delivery, template: Template): string | null => {
    if (delivery.validUntil !== undefined) return delivery.validUntil;
    const hours = delivery.validHours ?? template.validHours;
    return hours === null
      ? null
      : new Date(Date.parse(context.now()) + hours * HOUR_MS).toISOString();
  };

  /** Whether a commercial message may go to this address: the consent port's answer, else no. */
  const consents = (query: {
    channel: Channel;
    to: string;
    recipientType: RecipientType;
    partyType: string | null;
    partyId: string | null;
  }): boolean => context.options.consent?.allows(query) === true;

  /**
   * Writes a message to the outbox: one `communication_send` row per piece of work and
   * recipient, `queued` (or `expired` when its validity has already passed). The same key a
   * second time is the same message (`created: false`).
   */
  const queue = (input: QueueInput): SendOutcome => {
    const existing = sendByKey(input.key);
    if (existing !== null)
      return {
        status: "submitted",
        send: existing,
        messageStatus: existing.status,
        created: false,
      };
    const now = context.now();
    const expired = input.validUntil !== null && input.validUntil <= now;
    const row = stores.send.insert({
      idempotency_key: input.key,
      channel: input.channel,
      to_address: input.to,
      recipient_type: input.recipientType,
      template_id: input.template?.id ?? null,
      template_code: input.template?.code ?? null,
      trigger_id: input.triggerId,
      campaign_id: input.campaignId,
      party_type: input.partyType,
      party_id: input.partyId,
      source_type: input.sourceType,
      source_id: input.sourceId,
      commercial: input.commercial,
      subject: input.subject,
      body: input.text,
      html: input.html,
      whatsapp: input.whatsapp,
      valid_until: input.validUntil,
      status: expired ? "expired" : "queued",
      status_detail: expired ? texts.outbox.expired : null,
      provider_ref: null,
      sent_at: null,
      owner_node: data.nodeId,
      created_by: data.actor(),
    }) as unknown as SendRow;
    const send = toSend(row);
    context.emit({ type: "queued", send });
    return {
      status: "submitted",
      send,
      messageStatus: send.status,
      created: true,
    };
  };

  /** The key of a recipient within a piece of work: its party, else its addresses. */
  const recipientKey = (recipient: Recipient): string =>
    recipient.partyId ?? `${recipient.phone ?? ""}|${recipient.email ?? ""}`;

  const deliver = (delivery: Delivery): SendOutcome => {
    const { recipient } = delivery;
    const reachable = reachableChannels(recipient, delivery.channels);
    if (reachable.length === 0)
      return skipped(recipient, "no-address", {
        channels: channelNames(delivery.channels),
      });
    const locales = [...new Set([recipient.locale, "tr"])];
    let template: Template | null = null;
    let channel: Channel | null = null;
    for (const candidate of reachable) {
      template = variant(delivery.templateCode, candidate, locales);
      if (template !== null) {
        channel = candidate;
        break;
      }
    }
    if (template === null || channel === null)
      return skipped(recipient, "no-template", {
        code: delivery.templateCode,
        channels: channelNames(reachable),
      });
    const commercial = template.kind === "commercial";
    const footer = commercial
      ? commercialFooter(context.options.senderProfile, channel)
      : "";
    if (footer === null)
      return skipped(recipient, "no-sender", {
        channel: texts.channels[channel],
      });
    const composed = composeMessage(template, delivery.data, recipient, {
      ...(context.options.format === undefined
        ? {}
        : { format: context.options.format }),
      today: context.today(),
      footer,
    });
    if (!composed.ok)
      return skipped(recipient, composed.reason, {
        code: template.code,
        ...(composed.reason === "render-error"
          ? { problem: composed.problem }
          : { fields: composed.fields.join(", ") }),
      });
    // An e-mail address is kept in lower case, a phone in E.164 (`resolveRecipient`).
    const address = addressOf(recipient, channel) as string;
    const to = channel === "email" ? address.toLowerCase() : address;
    const party =
      recipient.partyType !== null && recipient.partyId !== null
        ? { partyType: recipient.partyType, partyId: recipient.partyId }
        : { partyType: null, partyId: null };
    if (
      commercial &&
      !consents({
        channel,
        to,
        recipientType: recipient.recipientType,
        ...party,
      })
    )
      return skipped(recipient, "no-consent", {
        channel: texts.channels[channel],
      });
    const rendered = composed.message;
    const sourced = delivery.sourceType !== null && delivery.sourceId !== null;
    return queue({
      key: `${delivery.key}:${recipientKey(recipient)}`,
      channel,
      to,
      recipientType: recipient.recipientType,
      ...party,
      sourceType: sourced ? delivery.sourceType : null,
      sourceId: sourced ? delivery.sourceId : null,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      whatsapp:
        template.whatsapp === null
          ? null
          : {
              name: template.whatsapp.name,
              language: template.whatsapp.language,
              params: rendered.params ?? [],
              headerText: null,
            },
      commercial,
      validUntil: validity(delivery, template),
      template,
      triggerId: delivery.triggerId ?? null,
      campaignId: delivery.campaignId ?? null,
    });
  };

  const send = (input: SendInput): SendOutcome[] =>
    context.tx(() => {
      const fields: Record<string, string | undefined> = {};
      if (
        typeof input.idempotencyKey !== "string" ||
        input.idempotencyKey.trim() === ""
      )
        fields.idempotencyKey = texts.validation.required;
      if (typeof input.templateCode !== "string" || input.templateCode === "")
        fields.templateCode = texts.validation.required;
      if (input.channels !== undefined && input.channels.length === 0)
        fields.channels = texts.validation.noChannel;
      if (
        input.validHours !== undefined &&
        input.validHours !== null &&
        !(
          Number.isSafeInteger(input.validHours) &&
          input.validHours >= 1 &&
          input.validHours <= LIMITS.validHours
        )
      )
        fields.validHours = fillText(texts.validation.invalidHours, {
          max: LIMITS.validHours,
        });
      context.invalid(fields);
      return input.recipients.map((recipientInput: RecipientInput) =>
        deliver({
          recipient: context.recipient(recipientInput),
          templateCode: input.templateCode,
          channels: input.channels ?? DEFAULT_CHANNELS,
          data: input.data ?? {},
          key: `send:${input.idempotencyKey}`,
          sourceType: input.sourceType ?? null,
          sourceId: input.sourceId ?? null,
          ...(input.validUntil === undefined
            ? {}
            : { validUntil: input.validUntil }),
          ...(input.validHours === undefined
            ? {}
            : { validHours: input.validHours }),
        })
      );
    });

  const outbound: SendingApi["outbound"] = {
    send: (message) =>
      context.tx((): OutboundResult => {
        const key = `outbound:${message.idempotencyKey}`;
        // A commercial message composed elsewhere (a reminder rule's greeting, Yönetmelik
        // md. 5/1) carries the sender and the refusal line like a template's (Kanun md. 7/2,
        // 8/2; Yönetmelik md. 8, 9), and none goes on a channel without them or without consent.
        const commercial = message.commercial === true;
        const footer = commercial
          ? commercialFooter(context.options.senderProfile, message.channel)
          : "";
        if (footer === null)
          return {
            status: "skipped",
            reason: fillText(texts.skip["no-sender"], {
              channel: texts.channels[message.channel],
            }),
          };
        const to =
          message.channel === "email"
            ? message.to.trim().toLowerCase()
            : (normalizePhone(message.to) ?? "");
        if (to === "")
          return {
            status: "skipped",
            reason: fillText(texts.skip["no-address"], {
              name: "?",
              channels: texts.channels[message.channel],
            }),
          };
        const recipientType = message.recipientType ?? "BIREYSEL";
        const party =
          message.partyType && message.partyId
            ? { partyType: message.partyType, partyId: message.partyId }
            : { partyType: null, partyId: null };
        if (
          commercial &&
          !consents({ channel: message.channel, to, recipientType, ...party })
        )
          return {
            status: "skipped",
            reason: fillText(texts.skip["no-consent"], {
              name: "?",
              channel: texts.channels[message.channel],
            }),
          };
        const outcome = queue({
          key,
          channel: message.channel,
          to,
          recipientType,
          ...party,
          ...(message.sourceType && message.sourceId
            ? { sourceType: message.sourceType, sourceId: message.sourceId }
            : { sourceType: null, sourceId: null }),
          subject: message.subject ?? null,
          text: withFooter(message.text, footer),
          html: null,
          whatsapp:
            message.template === undefined
              ? null
              : {
                  name: message.template.name,
                  language: message.template.language,
                  params: paramsOf(message.template.body),
                  headerText: message.template.headerText ?? null,
                },
          commercial,
          validUntil: message.validUntil ?? null,
          template: null,
          triggerId: null,
          campaignId: null,
        }) as Extract<SendOutcome, { status: "submitted" }>;
        return outcome.messageStatus === "queued"
          ? { status: "queued" }
          : outcome.messageStatus === "sent"
            ? { status: "sent" }
            : {
                status: "skipped",
                // Every state but `queued` and `sent` carries its sentence.
                reason: outcome.send.statusDetail as string,
              };
      }),
  };

  // The outbox --------------------------------------------------------------------------------

  const readMessage = (id: string): SendRecord => {
    const row = context.get<SendRow>(
      "SELECT * FROM communication_send WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? context.fail("messageNotFound") : toSend(row);
  };

  const notice = (): string | null =>
    context.options.sender === undefined ? texts.outbox.addonInactive : null;

  const listOutbox: SendingApi["listOutbox"] = (query = {}) => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    const filters: [string, string | undefined][] = [
      ["status", query.status],
      ["party_type", query.partyType],
      ["party_id", query.partyId],
      ["source_type", query.sourceType],
      ["source_id", query.sourceId],
      ["campaign_id", query.campaignId],
    ];
    for (const [column, value] of filters)
      if (value !== undefined) {
        where.push(`${column} = ?`);
        params.push(value);
      }
    const { offset, limit } = context.page(query);
    const clause = where.join(" AND ");
    return {
      rows: context
        .all<SendRow>(
          `SELECT * FROM communication_send WHERE ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
          ...params,
          limit,
          offset
        )
        .map(toSend),
      total: (
        context.get<{ n: number }>(
          `SELECT COUNT(*) AS n FROM communication_send WHERE ${clause}`,
          ...params
        ) as { n: number }
      ).n,
      senderActive: context.options.sender !== undefined,
      notice: notice(),
    };
  };

  /** Moves a message out of the queue (only from `queued`, on its owner). */
  const settle = (
    message: SendRecord,
    status: OutboxStatus,
    patch: Readonly<Record<string, unknown>> = {}
  ): SendRecord => {
    stores.send.update(message.id, message.version, { status, ...patch });
    return readMessage(message.id);
  };

  const cancelMessage: SendingApi["cancelMessage"] = (id, version) =>
    context.tx(() => {
      const message = readMessage(id);
      if (message.ownerNode !== data.nodeId) context.fail("messageNotOwner");
      if (message.status !== "queued" || inFlight.has(message.id))
        context.fail("messageNotQueued", {
          status: inFlight.has(message.id)
            ? texts.outbox.inFlight
            : texts.outboxStatuses[message.status],
        });
      return settle({ ...message, version }, "cancelled", {
        status_detail: texts.outbox.cancelled,
      });
    });

  /** The messages handed to the sender and not answered yet: they cannot be cancelled. */
  const inFlight = new Set<string>();
  let dispatching = false;

  /**
   * A queued message as it goes, or null when it does not go: cancelled meanwhile, expired, or
   * a commercial one whose consent was withdrawn (each marked, and counted in `result`).
   */
  const prepare = (
    id: SendId,
    result: DispatchResult
  ): OutgoingMessage | null =>
    context.tx(() => {
      const message = readMessage(id);
      if (message.status !== "queued") return null;
      if (message.validUntil !== null && message.validUntil <= context.now()) {
        settle(message, "expired", { status_detail: texts.outbox.expired });
        result.expired += 1;
        return null;
      }
      if (
        message.commercial &&
        !consents({
          channel: message.channel,
          to: message.to,
          recipientType: message.recipientType,
          partyType: message.partyType,
          partyId: message.partyId,
        })
      ) {
        settle(message, "no_consent", {
          status_detail: texts.outbox.noConsent,
        });
        result.noConsent += 1;
        return null;
      }
      return {
        id: message.id,
        idempotencyKey: message.idempotencyKey,
        channel: message.channel,
        to: message.to,
        recipientType: message.recipientType,
        subject: message.subject,
        text: message.text,
        html: message.html,
        whatsapp: message.whatsapp,
        commercial: message.commercial,
        validUntil: message.validUntil,
        partyType: message.partyType,
        partyId: message.partyId,
        sourceType: message.sourceType,
        sourceId: message.sourceId,
      };
    });

  /** Records the sender's answer on the message it was given. */
  const finish = (
    id: SendId,
    answer: SendResult,
    result: DispatchResult
  ): void =>
    context.tx(() => {
      const message = readMessage(id);
      if (answer.status === "sent") {
        settle(message, "sent", {
          sent_at: context.now(),
          provider_ref: answer.providerRef ?? null,
          status_detail: null,
        });
        result.sent += 1;
      } else {
        // A message with the sender cannot be cancelled (`inFlight`): it is still queued.
        settle(message, "failed", {
          status_detail: fillText(texts.outbox.senderFailed, {
            reason: answer.reason,
          }),
        });
        result.failed += 1;
      }
    });

  /** The sender's answer, or a failure for a throw or an answer it should not give. */
  const ask = async (
    sender: NonNullable<Context["options"]["sender"]>,
    message: OutgoingMessage
  ): Promise<SendResult> => {
    try {
      const answer = (await sender.send(message)) as Partial<SendResult> | null;
      if (answer?.status === "sent")
        return { status: "sent", providerRef: answer.providerRef ?? null };
      const reason = (answer as { reason?: unknown } | null)?.reason;
      return {
        status: "failed",
        reason: typeof reason === "string" ? reason : String(answer?.status),
      };
    } catch (error) {
      return { status: "failed", reason: messageOf(error) };
    }
  };

  const dispatchOutbox: SendingApi["dispatchOutbox"] = async (options = {}) => {
    const sender = context.options.sender;
    const result: DispatchResult = {
      senderActive: sender !== undefined,
      notice: notice(),
      sent: 0,
      failed: 0,
      expired: 0,
      noConsent: 0,
      busy: false,
    };
    // Without the message add-on nothing is tried: every message stays queued (ORTAK §13).
    if (sender === undefined) return result;
    if (dispatching) return { ...result, busy: true };
    dispatching = true;
    try {
      const limit =
        Number.isSafeInteger(options.limit) && (options.limit as number) > 0
          ? Math.min(options.limit as number, LIMITS.page)
          : DISPATCH_LIMIT;
      const ids = context
        .all<{ id: SendId }>(
          "SELECT id FROM communication_send WHERE owner_node = ? AND status = 'queued' AND deleted_at IS NULL ORDER BY created_at, id LIMIT ?",
          data.nodeId,
          limit
        )
        .map((row) => row.id);
      for (const id of ids) {
        const message = prepare(id, result);
        if (message === null) continue;
        inFlight.add(id);
        try {
          finish(id, await ask(sender, message), result);
        } finally {
          inFlight.delete(id);
        }
      }
    } finally {
      dispatching = false;
    }
    return result;
  };

  return {
    send,
    outbound,
    getMessage: readMessage,
    listOutbox,
    cancelMessage,
    dispatchOutbox,
    deliver,
  };
};

export { createSending };
export type { Delivery, SendingApi };
