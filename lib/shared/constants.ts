// The module's fixed vocabularies. Codes are English (data contract §3.1); the words a user reads
// are in `COMMUNICATION_TEXTS`.

/** The channels a template is written for (the user copies or prints the text). */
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
  /** One page of a list. */
  page: 500,
} as const;

/** The default page size of a list. */
const DEFAULT_PAGE = 50;

export {
  PARTY_CONTACT,
  CHANNELS,
  DEFAULT_LOW_SCORE,
  DEFAULT_PAGE,
  DIRECTIONS,
  EXTRACT_KINDS,
  COMMUNICATION_RECORD_TYPES,
  INTERACTION_CHANNELS,
  LIMITS,
  SCORE_RANGE,
  TEMPLATE_SYNTAXES,
};
