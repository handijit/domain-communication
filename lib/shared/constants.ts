// The module's fixed vocabularies. Codes are English (data contract §3.1); the words a user reads
// are in `COMMUNICATION_TEXTS`.

/**
 * What a template is in law (6563 sayılı Kanun md. 6; Ticari İletişim ve Ticari Elektronik
 * İletiler Hakkında Yönetmelik md. 5, md. 6): `informational` (an order's state, a due date, an
 * appointment; no consent needed, and it may not promote anything) or `commercial` (a campaign,
 * a greeting, a discount; queued only with the recipient's consent, which the consent port answers).
 */
const TEMPLATE_KINDS = ["informational", "commercial"] as const;

/** The channels a message goes on (the message add-on sends them). */
const CHANNELS = ["sms", "whatsapp", "email"] as const;

/**
 * How a template's text is read (`@handijitcom/doc-template`): `full`, the whole language (fields,
 * loops, conditions, formats), or `fields`, only `{{name}}` placeholders (a provider's own
 * template style).
 */
const TEMPLATE_SYNTAXES = ["full", "fields"] as const;

/** Where an interaction happened. */
const INTERACTION_CHANNELS = [
  "phone",
  "sms",
  "whatsapp",
  "email",
  "visit",
  "note",
  "other",
] as const;

/** Who started an interaction: the person (`in`) or the business (`out`). */
const DIRECTIONS = ["in", "out"] as const;

/**
 * A campaign's states: `draft` until it is started, `running` while recipients wait, `paused`
 * by the user, `done` when every recipient was handled, `cancelled` by the user.
 */
const CAMPAIGN_STATUSES = [
  "draft",
  "running",
  "paused",
  "done",
  "cancelled",
] as const;

/**
 * The order a campaign's list is frozen in when it starts: `name`, Turkish name order (the
 * default), or `region`, by the region each person is served in (`RecipientInput.region`, Turkish
 * order, people without one last), then by address, then by name, so a day's invitations fall
 * in one area (servis E14: "kampanyaya bölge sırası").
 */
const CAMPAIGN_ORDERS = ["name", "region"] as const;

/**
 * The hours a time-sensitive message stays worth sending ("yola çıktı", a match's invitation):
 * a template, a trigger or a send given these hours (`validHours: TIME_SENSITIVE_HOURS`) is
 * written to the outbox with that validity, and the outbox lets it expire instead of
 * sending it late (servis "zaman duyarlı iptal (24 saat)", üye G16).
 */
const TIME_SENSITIVE_HOURS = 24;

/**
 * A message's state in the outbox: `queued` until the message add-on's sender takes it (without
 * the add-on it stays queued), then `sent` or `failed`; `cancelled` by the user while queued,
 * `expired` when its validity passed before it went (the 24-hour cancel of a time-sensitive
 * message), `no_consent` when a commercial message's consent was withdrawn before it went.
 */
const OUTBOX_STATUSES = [
  "queued",
  "sent",
  "failed",
  "cancelled",
  "expired",
  "no_consent",
] as const;

/**
 * A recipient in İYS's terms: a consumer (`BIREYSEL`) or a merchant (`TACIR`). Consent is kept
 * per address, channel and recipient type, so the type follows the consent the business recorded.
 */
const RECIPIENT_TYPES = ["BIREYSEL", "TACIR"] as const;

/** A campaign recipient: still to send, written to the outbox, or left out (and why). */
const RECIPIENT_STATUSES = ["pending", "submitted", "skipped"] as const;

/**
 * The reasons a campaign waits at a recipient instead of leaving them out: gaps of the company's
 * (no template, no sender's line, a field its own data lacks, a template that cannot be written),
 * which would leave out everyone after them alike. The recipient and the rest stay pending.
 */
const HOLD_REASONS = [
  "no-template",
  "no-sender",
  "missing-data",
  "render-error",
] as const;

/**
 * What a request extraction rule finds: a phone number, an e-mail address, a licence plate, a
 * date, one of a list of words, or the user's own pattern.
 */
const EXTRACT_KINDS = [
  "phone",
  "email",
  "plate",
  "date",
  "keyword",
  "pattern",
] as const;

/** The record types of the module (data contract §3.2), for polymorphic references. */
const COMMUNICATION_RECORD_TYPES = {
  template: "communication.template",
  trigger: "communication.trigger",
  audience: "communication.audience",
  campaign: "communication.campaign",
  campaignRecipient: "communication.campaign_recipient",
  send: "communication.send",
  interaction: "communication.interaction",
  satisfaction: "communication.satisfaction",
  extractRule: "communication.extract_rule",
} as const;

/** The record type of a `@handijitcom/domain-party` contact, the usual party of a message. */
const PARTY_CONTACT = "party.contact";

/** The lowest and highest satisfaction score. */
const SCORE_RANGE = { min: 1, max: 5 } as const;

/**
 * A score at or below this opens a task by default (servis N12: "3 ve altı görev açar"); a
 * program passes its own with the service's `lowScore` option.
 */
const DEFAULT_LOW_SCORE = 3;

/** Limits that keep a record or a request within what a screen and a message can hold. */
const LIMITS = {
  /** A code (template, a short key). */
  code: 40,
  /** A name. */
  name: 120,
  /** A template's subject. */
  subject: 200,
  /** A template's text or HTML. */
  body: 20_000,
  /** A note or an interaction's summary. */
  note: 4_000,
  /** A record type (`workorder.work_order`). */
  recordType: 64,
  /** A trigger's event name (`workorder.work_order.transitioned`). */
  event: 64,
  /** A status code a trigger waits for. */
  status: 64,
  /** A stage code a trigger waits for. */
  stage: 64,
  /** A trigger condition (`@handijitcom/formula`). */
  condition: 2_000,
  /** A text given to request extraction; the rest is not read. */
  extractText: 10_000,
  /** A user's extraction pattern. */
  pattern: 200,
  /**
   * A user's pattern reads the text line by line, a longer line in pieces of at most this many
   * characters (cut after a space where there is one): a pattern's cost grows with the length
   * it reads, and the data process answers every other call only when it is done.
   */
  patternPiece: 200,
  /**
   * The most a user's pattern may try at one place of a piece: the product of its repetitions'
   * choices (`?` two, `{2,5}` four, an open `*`, `+` or `{n,}` half a piece). Two open
   * repetitions (`no:? *(\d+)`) fit; three, or a repeated group that repeats inside, do not.
   */
  patternCost: 20_000,
  /** The words of a keyword rule. */
  keywords: 50,
  /** The hours a time-sensitive message stays worth sending. */
  validHours: 24 * 31,
  /** A campaign's daily capacity. */
  dailyCap: 100_000,
  /** The members a broadcast list resolves to. */
  audience: 50_000,
  /** The parties a list names by hand. */
  listedParties: 10_000,
  /** One page of a list. */
  page: 500,
} as const;

/** The default page size of a list. */
const DEFAULT_PAGE = 50;

export {
  CAMPAIGN_ORDERS,
  CAMPAIGN_STATUSES,
  PARTY_CONTACT,
  CHANNELS,
  DEFAULT_LOW_SCORE,
  DEFAULT_PAGE,
  DIRECTIONS,
  EXTRACT_KINDS,
  HOLD_REASONS,
  OUTBOX_STATUSES,
  COMMUNICATION_RECORD_TYPES,
  INTERACTION_CHANNELS,
  LIMITS,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  SCORE_RANGE,
  TEMPLATE_KINDS,
  TEMPLATE_SYNTAXES,
  TIME_SENSITIVE_HOURS,
};
