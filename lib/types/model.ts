import type { FormulaValues, VariableDeclaration } from "@handijitcom/formula";

import type {
  CAMPAIGN_ORDERS,
  CAMPAIGN_STATUSES,
  CHANNELS,
  DIRECTIONS,
  EXTRACT_KINDS,
  INTERACTION_CHANNELS,
  OUTBOX_STATUSES,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  TEMPLATE_KINDS,
  TEMPLATE_SYNTAXES,
} from "../shared/constants";
import type {
  AudienceId,
  CampaignId,
  CampaignRecipientId,
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  SendId,
  TemplateId,
  TriggerId,
} from "./ids";

/** Informational or commercial (see `TEMPLATE_KINDS`). */
type TemplateKind = (typeof TEMPLATE_KINDS)[number];
/** SMS, WhatsApp or e-mail. */
type Channel = (typeof CHANNELS)[number];
/** The whole template language, or `{{name}}` placeholders only. */
type TemplateSyntax = (typeof TEMPLATE_SYNTAXES)[number];
/** Where an interaction happened. */
type InteractionChannel = (typeof INTERACTION_CHANNELS)[number];
/** Who started an interaction. */
type Direction = (typeof DIRECTIONS)[number];
/** The order a campaign's list is frozen in (see `CAMPAIGN_ORDERS`). */
type CampaignOrder = (typeof CAMPAIGN_ORDERS)[number];
/** A campaign's state. */
type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
/** A campaign recipient's state. */
type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];
/** What an extraction rule finds. */
type ExtractKind = (typeof EXTRACT_KINDS)[number];
/** A consumer or a merchant in İYS's terms (see `RECIPIENT_TYPES`). */
type RecipientType = (typeof RECIPIENT_TYPES)[number];
/** A message's state in the outbox (see `OUTBOX_STATUSES`). */
type OutboxStatus = (typeof OUTBOX_STATUSES)[number];
/** What every record of a main table carries besides its fields (data contract §2.1). */
type RecordMeta = {
  /** The optimistic lock: pass it back to change or delete the record. */
  version: number;
  /** ISO 8601 UTC. */
  createdAt: string;
  /** ISO 8601 UTC. */
  updatedAt: string;
};
/** A record of another package, as a polymorphic reference (data contract §3.2). */
type PartyRef = {
  /** Its record type, `<package>.<entity>` (`party.contact`). */
  partyType: string;
  /** Its UUIDv7 id. */
  partyId: string;
};
/**
 * A WhatsApp template message: the approved template's name and language, and the body's
 * positional parameters (`{{1}}`, `{{2}}` …), each written in the template language.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview
 */
type WhatsappSpec = {
  /** The approved template's name (lower case, digits and `_`). */
  name: string;
  /** Its language code (`tr`, `en_US`). */
  language: string;
  /** The body's parameters in order, each a template (`{{recipient.name}}`). */
  params: string[];
};
/**
 * A message template: one channel and one language of a message a program sends (`code`). The
 * same code may have a template per channel and language; a trigger or a campaign names the
 * code and the service picks the template that fits the recipient.
 */
type Template = RecordMeta & {
  id: TemplateId;
  /** The message's code (`appointment_reminder`); unique with `channel` and `locale`. */
  code: string;
  channel: Channel;
  /** The language the text is written in (`tr`, `en`). */
  locale: string;
  name: string;
  kind: TemplateKind;
  syntax: TemplateSyntax;
  /** The e-mail's subject. */
  subject: string | null;
  /** The SMS text, the e-mail's plain text, or the text kept in the log for WhatsApp. */
  body: string;
  /** The e-mail's HTML alternative. */
  html: string | null;
  /** The WhatsApp template (required on that channel). */
  whatsapp: WhatsappSpec | null;
  /** Hours the message stays worth sending once submitted (24 for "yola çıktı"); null: always. */
  validHours: number | null;
  isActive: boolean;
  note: string | null;
  /**
   * The kind of record the message is about (`membership.match`, `shift.definition`), one of the
   * service's `subjects`: the template reads that subject's variables (a match's opponent, a
   * shift's start), as `templateSubjects` lists them for the editor. Null: any message.
   */
  subjectType: string | null;
  /**
   * The fields the template reads (subject, text, HTML and WhatsApp parameters), each once, as
   * `@handijitcom/doc-template` lists them; a screen shows them as the template's variables.
   */
  fields: string[];
};
/** What `saveTemplate` takes: a new template without `id`, a change with `id` and `version`. */
type TemplateInput = {
  id?: TemplateId;
  version?: number;
  code: string;
  channel: Channel;
  /** Default `tr`. */
  locale?: string;
  name: string;
  kind: TemplateKind;
  /** Default `full`. */
  syntax?: TemplateSyntax;
  subject?: string | null;
  body: string;
  html?: string | null;
  whatsapp?: WhatsappSpec | null;
  validHours?: number | null;
  /** Default true. */
  isActive?: boolean;
  note?: string | null;
  /**
   * One of the service's `subjects`; the template may then read only that subject's variables
   * and the recipient's own fields (`recipient.*`). Default none.
   */
  subjectType?: string | null;
};
/** What `listTemplates` takes. */
type TemplateQuery = {
  /** Words at the start of a word of the code or the name (Turkish-folded). */
  query?: string;
  code?: string;
  channel?: Channel;
  kind?: TemplateKind;
  /** Only the templates of this subject (the invitations of a match, of a shift). */
  subjectType?: string;
  /** Default `all`. */
  active?: boolean | "all";
  offset?: number;
  limit?: number;
};
/**
 * A variable a subject's templates may read (`match.opponent`), as the program declares it: what the
 * user reads in the editor and a value the preview shows when it is given no data.
 */
type TemplateVariable = {
  /** What the user reads ("Rakip takım"). */
  label: string;
  /** A sample value for the preview ("Yıldızspor"). */
  sample?: unknown;
};
/**
 * A kind of record messages are about, with the variables its templates read (a match's
 * invitation: the opponent, the time, the meeting point), as the program declares it to the
 * service (`subjects`).
 */
type TemplateSubject = {
  /** What the user reads ("Maç daveti"). */
  label: string;
  /**
   * The variables, by their path in the data a send passes (`match.opponent`, `shift.start`);
   * a list (`squad`) covers its items' fields (`squad[].name`) too.
   */
  variables: Readonly<Record<string, TemplateVariable>>;
};
/** A subject as `templateSubjects` lists it for the template editor. */
type TemplateSubjectInfo = {
  subjectType: string;
  label: string;
  /** In the order the program declared them. */
  variables: {
    name: string;
    label: string;
    sample: unknown;
  }[];
};
/**
 * An event a program reports (`fire`), as the program declares it to the service: its label,
 * the record type it is about, the statuses it may carry and the variables a trigger's
 * condition may read (`@handijitcom/formula` declarations).
 */
type EventDefinition = {
  /** What the user reads in the trigger screen ("İş emri durumu değişti"). */
  label: string;
  /** The record type the event is about (`workorder.work_order`). */
  subjectType?: string;
  /** The statuses the event carries, when it is a status change; a trigger may wait for one. */
  statuses?: readonly string[];
  /**
   * The stages the event carries (a work order's stage beside its status, a case file's stage);
   * a trigger may wait for one.
   */
  stages?: readonly string[];
  /** What a condition may read, by name. */
  variables?: Readonly<Record<string, VariableDeclaration>>;
};
/** A status or event trigger: which message goes when an event happens. */
type Trigger = RecordMeta & {
  id: TriggerId;
  name: string;
  /** The event it waits for (a key of the service's `events`). */
  event: string;
  /** The status it waits for (`ready`), or any. */
  status: string | null;
  /** The stage it waits for (`teshis`), or any. */
  stage: string | null;
  /** A `@handijitcom/formula` condition over the event's variables, or none. */
  condition: string | null;
  /** The message it sends (a template code). */
  templateCode: string;
  /** The channels in order of preference: the first the recipient can be reached on is used. */
  channels: Channel[];
  /** Overrides the template's hours of validity. */
  validHours: number | null;
  isActive: boolean;
  note: string | null;
};
/** What `saveTrigger` takes. */
type TriggerInput = {
  id?: TriggerId;
  version?: number;
  name: string;
  event: string;
  status?: string | null;
  /** One of the event's `stages` when it declares them. Default any. */
  stage?: string | null;
  condition?: string | null;
  templateCode: string;
  channels: readonly Channel[];
  validHours?: number | null;
  /** Default true. */
  isActive?: boolean;
  note?: string | null;
};
/**
 * Whom a message goes to. A party of `party.contact` with neither phone nor e-mail takes them
 * (and its name) from `@handijitcom/domain-party` through the service's `contacts` port.
 */
type RecipientInput = {
  partyType?: string | null;
  partyId?: string | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  /** A consumer or a merchant in İYS's terms, as the consent was recorded. Default `BIREYSEL`. */
  recipientType?: RecipientType;
  /** The language the person reads; default `tr`. */
  locale?: string | null;
  /** The recipient's own template fields (`{{recipient.debt}}`). */
  data?: Readonly<Record<string, unknown>>;
  /**
   * The region the person is served in (bölge, a district): a campaign in `region` order sends
   * a region's people one after another.
   */
  region?: string | null;
  /**
   * What tells the person's address from another (a location's id, or the address written out):
   * compared Turkish-folded with spaces collapsed. A campaign that keeps one address to one day
   * (`sameAddressSameDay`) sends the people of an address on the same day.
   */
  addressKey?: string | null;
};
/** A recipient as the service resolved it. */
type Recipient = {
  partyType: string | null;
  partyId: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  recipientType: RecipientType;
  locale: string;
  data: Readonly<Record<string, unknown>>;
  /** The region it was given, when it was given one. */
  region?: string;
  /** Its address key, folded (`RecipientInput.addressKey`), when it was given one. */
  addressKey?: string;
};
/** What `fire` takes: an event a program reports, with whom it concerns. */
type FireInput = {
  /** A key of the service's `events`. */
  event: string;
  /** The record the event is about (`workorder.work_order`). */
  subjectType: string;
  subjectId: string;
  /** The status the record moved to, for a status trigger. */
  status?: string | null;
  /** The stage the record is in (or moved to), for a trigger that waits for a stage. */
  stage?: string | null;
  /**
   * One per occurrence (the workflow transition's id): the same event fired twice with the same
   * key sends once.
   */
  eventKey: string;
  /** What a condition reads (the event's declared variables). */
  values?: FormulaValues;
  /** The template's fields (`{{workOrder.no}}`). */
  data?: Readonly<Record<string, unknown>>;
  recipients: readonly RecipientInput[];
};
/** A one-off message from a template (a person's card, a reminder rule). */
type SendInput = {
  templateCode: string;
  recipients: readonly RecipientInput[];
  /** Default: every channel, SMS first, then WhatsApp, then e-mail. */
  channels?: readonly Channel[];
  data?: Readonly<Record<string, unknown>>;
  /** The record the message is about. Both or neither. */
  sourceType?: string | null;
  sourceId?: string | null;
  /** One per piece of work: sending again with the same key sends nothing new. */
  idempotencyKey: string;
  /** Overrides the template's validity: after this instant (ISO 8601 UTC) it is not sent. */
  validUntil?: string | null;
  /**
   * Overrides the template's hours of validity, from now (`TIME_SENSITIVE_HOURS` for a
   * time-sensitive message); `validUntil` wins over it.
   */
  validHours?: number | null;
};
/** Why a recipient got no message. */
type SkipReason =
  /** No address on any of the channels asked for. */
  | "no-address"
  /**
   * No active template of the code on a channel the recipient can be reached on, in their
   * language or `tr`. A campaign holds there instead (`CampaignRunResult.held`).
   */
  | "no-template"
  /**
   * The template reads fields of the recipient (under `recipient`, or an item of a list) that have
   * no value: this person's gap.
   */
  | "missing-fields"
  /**
   * The template reads fields of the caller's own data (outside `recipient`: a campaign's `data`,
   * a `fire`'s or a `send`'s) that have no value: the same gap for every recipient of the piece
   * of work. A campaign holds there instead (`CampaignRunResult.held`).
   */
  | "missing-data"
  /**
   * The template cannot be written with the data (doc-template's `TemplateError`: a format over
   * a value it cannot take, a number that is not a safe integer); `detail` carries its sentence.
   * A campaign holds there instead (`CampaignRunResult.held`).
   */
  | "render-error"
  /**
   * A commercial message, but the sender's identity or opt-out line for the channel is missing.
   * A campaign holds there instead (`CampaignRunResult.held`).
   */
  | "no-sender"
  /**
   * A commercial message to someone who has not given consent on the channel (6563 sayılı Kanun
   * md. 6): the consent port says no, or the program bound none. Never queued; a campaign goes
   * on with the next recipient and the capacity is not used.
   */
  | "no-consent";
/** What happened to one recipient of a send, a trigger or a campaign. */
type SendOutcome =
  | {
      /** Written to the outbox (`communication_send`). */
      status: "submitted";
      send: SendRecord;
      /** The message's state right after it was written: `queued`, or `expired` when its validity had already passed. */
      messageStatus: OutboxStatus;
      /** False when the same piece of work had been written before. */
      created: boolean;
    }
  | {
      status: "skipped";
      reason: SkipReason;
      /** In the user's words. */
      detail: string;
      recipient: Recipient;
    };
/** A WhatsApp template message as it is queued: the approved template and its body's values. */
type QueuedWhatsapp = {
  name: string;
  language: string;
  /** The body's parameters, rendered: positional (`{{1}}` …) or named. */
  params: string[] | Record<string, string>;
  /** The value of a text header's one parameter, or null. */
  headerText: string | null;
};
/**
 * One message of the outbox (`communication_send`): what goes, to whom, and what sent it
 * (template, trigger, campaign, the record it is about). It waits `queued` until the message
 * add-on's sender (`MessageSender`) takes it; without the add-on it stays queued.
 */
type SendRecord = RecordMeta & {
  id: SendId;
  /** One per piece of work and recipient: the same work twice writes one message. */
  idempotencyKey: string;
  channel: Channel;
  /** The address: a Turkish number in E.164 (`+905321234567`) or an e-mail address. */
  to: string;
  recipientType: RecipientType;
  templateId: TemplateId | null;
  templateCode: string | null;
  triggerId: TriggerId | null;
  campaignId: CampaignId | null;
  partyType: string | null;
  partyId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  commercial: boolean;
  /** The e-mail's subject. */
  subject: string | null;
  /** The SMS text, the e-mail's plain text, or the text kept for a WhatsApp template. */
  text: string;
  /** The e-mail's HTML alternative. */
  html: string | null;
  whatsapp: QueuedWhatsapp | null;
  /** After this instant (ISO 8601 UTC) it is not sent but expires; null: always worth sending. */
  validUntil: string | null;
  status: OutboxStatus;
  /** Why it failed or did not go, in the user's words; null while queued or once sent. */
  statusDetail: string | null;
  /** The provider's id of the sent message, when the sender gave one. */
  providerRef: string | null;
  /** When the sender handed it to the provider. */
  sentAt: string | null;
  /** The installation that delivers it (`@handijitcom/data`'s node id): only it sends the row. */
  ownerNode: string;
  createdBy: string | null;
};
/** What `listOutbox` takes. */
type OutboxQuery = {
  status?: OutboxStatus;
  partyType?: string;
  partyId?: string;
  sourceType?: string;
  sourceId?: string;
  campaignId?: CampaignId;
  offset?: number;
  limit?: number;
};
/** A page of the outbox, newest first, with whether the message add-on is attached. */
type OutboxPage = {
  rows: SendRecord[];
  total: number;
  /** Whether a sender is attached (the message add-on is enabled). */
  senderActive: boolean;
  /** Without a sender, the sentence a screen shows above the queue; null with one. */
  notice: string | null;
};
/**
 * The message the package hands to the message add-on's sender: a queued outbox row as it is
 * to go. The add-on (SMS providers, WhatsApp Cloud API, SMTP) sends it and answers.
 */
type OutgoingMessage = {
  /** The outbox row's id. */
  id: SendId;
  /** One per message: a provider call repeated after a crash must not send twice. */
  idempotencyKey: string;
  channel: Channel;
  to: string;
  recipientType: RecipientType;
  subject: string | null;
  text: string;
  html: string | null;
  whatsapp: QueuedWhatsapp | null;
  commercial: boolean;
  validUntil: string | null;
  partyType: string | null;
  partyId: string | null;
  sourceType: string | null;
  sourceId: string | null;
};
/** What the sender did with one message. */
type SendResult =
  | {
      /** Handed to the provider. */
      status: "sent";
      /** The provider's id of the message, when it gives one. */
      providerRef?: string | null;
    }
  | {
      /** Refused by the provider or not reached; the message is not tried again. */
      status: "failed";
      /** Why, in the user's words. */
      reason: string;
    };
/**
 * The message add-on's registration point (ORTAK §13, D4): sends one message and answers. The
 * program binds it only when the licence has the add-on (`@handijitcom/engine-kit`'s
 * `isAddonEnabled`); without it the outbox keeps every message queued and nothing is sent.
 */
type MessageSender = {
  send: (message: OutgoingMessage) => SendResult | Promise<SendResult>;
};
/** What `dispatchOutbox` did. */
type DispatchResult = {
  /** Whether a sender is attached; without one nothing was tried and every message stays queued. */
  senderActive: boolean;
  /** Without a sender, the sentence a screen shows; null with one. */
  notice: string | null;
  sent: number;
  failed: number;
  /** Queued messages whose validity passed before they went. */
  expired: number;
  /** Queued commercial messages whose consent was withdrawn before they went. */
  noConsent: number;
  /** Another dispatch of this service was still running: this one did nothing. */
  busy: boolean;
};
/** What the consent port is asked about a commercial message. */
type ConsentQuery = {
  channel: Channel;
  /** The address, E.164 or e-mail. */
  to: string;
  recipientType: RecipientType;
  partyType: string | null;
  partyId: string | null;
};
/**
 * The program's consent register (the message add-on's İYS sync, or consent marked by hand):
 * whether a commercial message may go to this address on this channel. Informational messages
 * never ask. Without the port no commercial message is queued (`no-consent`).
 */
type ConsentPort = {
  allows: (query: ConsentQuery) => boolean;
};
/** A broadcast list: a saved filter over a source of people, with people added or left out. */
type Audience = RecordMeta & {
  id: AudienceId;
  name: string;
  /** `party` (the contacts of `@handijitcom/domain-party`) or a source the program registered. */
  source: string;
  /** The source's saved filter (for `party`: `PartyAudienceFilter`). */
  filter: Readonly<Record<string, unknown>>;
  /** People added by hand. */
  include: PartyRef[];
  /** People left out by hand. */
  exclude: PartyRef[];
  isActive: boolean;
  note: string | null;
};
/** What `saveAudience` takes. */
type AudienceInput = {
  id?: AudienceId;
  version?: number;
  name: string;
  source: string;
  filter?: Readonly<Record<string, unknown>>;
  include?: readonly PartyRef[];
  exclude?: readonly PartyRef[];
  isActive?: boolean;
  note?: string | null;
};
/** The saved filter of a `party` list: `@handijitcom/domain-party`'s contact list query. */
type PartyAudienceFilter = {
  query?: string;
  kind?: "all" | "customer" | "supplier" | "employee" | "other";
  status?: "active" | "passive" | "all";
  tagId?: string | null;
  groupId?: string | null;
};
/**
 * A source of people a program registers (a site's flats by block, members by debt): it checks
 * a saved filter and resolves it to recipients.
 */
type AudienceSource = {
  /** What the user reads ("Site sakinleri"). */
  label: string;
  /** The filter's problem in the user's words, or null when it is fine. */
  check?: (filter: Readonly<Record<string, unknown>>) => string | null;
  /** The people the filter selects today, at most `limit`. */
  resolve: (
    filter: Readonly<Record<string, unknown>>,
    context: {
      limit: number;
    }
  ) => readonly RecipientInput[];
};
/** A campaign: one message to a broadcast list, a capacity's worth a day, in order. */
type Campaign = RecordMeta & {
  id: CampaignId;
  name: string;
  templateCode: string;
  audienceId: AudienceId;
  channels: Channel[];
  status: CampaignStatus;
  /** At most this many messages a day (the company's day). */
  dailyCap: number;
  /** Not before this time of day (`HH:MM`, the company's time zone). */
  sendAfter: string | null;
  /** Only on business days (`@handijitcom/tr-codes`' calendar). */
  businessDaysOnly: boolean;
  /** The order the list is frozen in when it starts (see `CAMPAIGN_ORDERS`). */
  orderBy: CampaignOrder;
  /**
   * The people of one address (`RecipientInput.addressKey`) go one after another and on the
   * same day: a day's capacity that cannot take all of the next address leaves it to the next
   * day, unless the address alone has more people than a day's capacity.
   */
  sameAddressSameDay: boolean;
  /** The template's fields shared by every recipient. */
  data: Readonly<Record<string, unknown>>;
  startedAt: string | null;
  finishedAt: string | null;
  /**
   * The installation that owns it (`@handijitcom/data`'s node id): the one that made the draft,
   * the only one that changes, starts and sends it.
   */
  ownerNode: string | null;
  note: string | null;
  /** The recipients in each state (derived). */
  counts: Record<RecipientStatus, number>;
};
/** What `saveCampaign` takes (a draft only). */
type CampaignInput = {
  id?: CampaignId;
  version?: number;
  name: string;
  templateCode: string;
  audienceId: AudienceId;
  /** Default `["sms"]`. */
  channels?: readonly Channel[];
  dailyCap: number;
  sendAfter?: string | null;
  /** Default false. */
  businessDaysOnly?: boolean;
  /** Default `name`. */
  orderBy?: CampaignOrder;
  /** Default false. */
  sameAddressSameDay?: boolean;
  data?: Readonly<Record<string, unknown>>;
  note?: string | null;
};
/** One recipient of a campaign, in its sending order. */
type CampaignRecipient = RecordMeta & {
  id: CampaignRecipientId;
  campaignId: CampaignId;
  /** The order it goes in, from 1. */
  sequence: number;
  partyType: string | null;
  partyId: string | null;
  name: string;
  /** The addresses as they were when the campaign started (the list is frozen then). */
  phone: string | null;
  email: string | null;
  /** The region and the address key as they were when the campaign started. */
  region: string | null;
  addressKey: string | null;
  status: RecipientStatus;
  /** The company's day it was handed over. */
  submittedOn: string | null;
  /** Its message in the outbox. */
  sendId: SendId | null;
  /** Why it was left out, in the user's words. */
  reason: string | null;
};
/** What `runCampaigns` did. */
type CampaignRunResult = {
  /** The campaigns that sent or left out someone. */
  campaigns: CampaignId[];
  submitted: number;
  skipped: number;
  /** The campaigns that have no recipient left. */
  finished: CampaignId[];
  /**
   * The campaigns that stopped at a recipient for a gap of the company's (`HOLD_REASONS`): the
   * sender's line for the channel is not set (`no-sender`), the message has no active template
   * on a channel the recipient is reachable on, in their language or `tr` (`no-template`), the
   * template reads a field the campaign's own data lacks (`missing-data`), or it cannot be
   * written with the data (`render-error`). The recipient and the rest stay pending until it is
   * filled; the campaign stays `running`.
   */
  held: CampaignId[];
  /** Why each campaign in `held` waits: the reason and its sentence, in the user's words. */
  problems: CampaignProblem[];
};
/** Why a campaign waits at its next recipient (`CampaignRunResult.problems`). */
type CampaignProblem = {
  campaignId: CampaignId;
  reason: SkipReason;
  /** In the user's words. */
  message: string;
};
/** One day of a campaign's remaining plan. */
type CampaignPlanDay = {
  date: string;
  count: number;
};
/** A call, visit, note or message recorded on a person's card. */
type Interaction = {
  id: InteractionId;
  partyType: string;
  partyId: string;
  /** The record it is about (a work order), or none. */
  subjectType: string | null;
  subjectId: string | null;
  channel: InteractionChannel;
  direction: Direction;
  summary: string;
  /** When it happened (ISO 8601 UTC). */
  occurredAt: string;
  createdAt: string;
  createdBy: string | null;
  /** The interaction this row takes back (a correction), or null. */
  voids: InteractionId | null;
  /** The correction that took this one back, or null. */
  voidedBy: InteractionId | null;
};
/** What `recordInteraction` takes. */
type InteractionInput = {
  partyType: string;
  partyId: string;
  subjectType?: string | null;
  subjectId?: string | null;
  channel: InteractionChannel;
  direction: Direction;
  summary: string;
  /** Default now. */
  occurredAt?: string;
};
/** What `listInteractions` takes. */
type InteractionQuery = {
  partyType?: string;
  partyId?: string;
  subjectType?: string;
  subjectId?: string;
  /** Default false: corrections and what they took back are left out. */
  includeVoided?: boolean;
  offset?: number;
  limit?: number;
};
/** One line of a person's card: a message, an interaction or a satisfaction score. */
type TimelineEntry =
  | {
      kind: "message";
      at: string;
      /** The outbox row, with what sent it. */
      message: SendRecord;
    }
  | {
      kind: "interaction";
      at: string;
      interaction: Interaction;
    }
  | {
      kind: "satisfaction";
      at: string;
      satisfaction: Satisfaction;
    };
/** What `timeline` takes. */
type TimelineQuery = PartyRef & {
  /** Only what happened before this instant (the next page). */
  before?: string;
  /** Default 50, at most 500. */
  limit?: number;
};
/** A satisfaction score of a record (a work order, a stay). */
type Satisfaction = RecordMeta & {
  id: SatisfactionId;
  subjectType: string;
  subjectId: string;
  partyType: string | null;
  partyId: string | null;
  /** From `SCORE_RANGE.min` to `SCORE_RANGE.max`. */
  score: number;
  note: string | null;
  channel: InteractionChannel | null;
  recordedAt: string;
  /** The task a low score opened (`@handijitcom/domain-reminder`, through the tasks port). */
  taskType: string | null;
  taskId: string | null;
};
/** What `recordSatisfaction` takes. */
type SatisfactionInput = {
  subjectType: string;
  subjectId: string;
  partyType?: string | null;
  partyId?: string | null;
  score: number;
  note?: string | null;
  channel?: InteractionChannel | null;
  /** Default now. */
  recordedAt?: string;
};
/** What `updateSatisfaction` changes. */
type SatisfactionPatch = {
  score?: number;
  note?: string | null;
  channel?: InteractionChannel | null;
};
/** What `satisfactionSummary` takes. */
type SatisfactionQuery = {
  subjectType?: string;
  /** From this company day. */
  from?: string;
  /** Up to this company day. */
  to?: string;
};
/** Scores counted. */
type SatisfactionSummary = {
  count: number;
  /** The mean score times 100, rounded half away from zero (412 is 4.12); null with no score. */
  averageHundredths: number | null;
  /** How many of each score, lowest first. */
  distribution: number[];
  /** How many are at or below the low mark. */
  low: number;
};
/** What a low score asks the program to open (a task of `@handijitcom/domain-reminder`). */
type TaskRequest = {
  /** The record the task is about: the scored record. */
  targetType: string;
  targetId: string;
  partyType: string | null;
  partyId: string | null;
  /** In the user's words ("Düşük memnuniyet: 2/5"). */
  title: string;
  note: string | null;
  score: number;
};
/** The task the program opened. */
type TaskRef = {
  type: string;
  id: string;
};
/** The program's tasks, behind the package's outbound port (the engine binds it). */
type TaskPort = {
  open: (task: TaskRequest) => TaskRef | null;
};
/** A request extraction rule. */
type ExtractRule = RecordMeta & {
  id: ExtractRuleId;
  name: string;
  /** The request's field it fills (`phone`, `device`, `fault`). */
  field: string;
  kind: ExtractKind;
  /** For `pattern`: a regular expression; its first group is the value when it has one. */
  pattern: string | null;
  /** For `keyword`: the words (any of them, Turkish-folded, at word boundaries). */
  keywords: string[];
  /** For `keyword`: the value to fill; default the word found. */
  value: string | null;
  /** Higher goes first; the first match of a field wins. */
  priority: number;
  isActive: boolean;
};
/** What `saveExtractRule` takes. */
type ExtractRuleInput = {
  id?: ExtractRuleId;
  version?: number;
  name: string;
  field: string;
  kind: ExtractKind;
  pattern?: string | null;
  keywords?: readonly string[];
  value?: string | null;
  /** Default 0. */
  priority?: number;
  /** Default true. */
  isActive?: boolean;
};
/** A rule as the extractor reads it (a saved rule, or one of `DEFAULT_EXTRACT_RULES`). */
type ExtractRuleSpec = Pick<
  ExtractRule,
  "field" | "kind" | "pattern" | "keywords" | "value" | "priority"
> & {
  id: ExtractRuleId | null;
};
/** One value found in a text. */
type ExtractedValue = {
  field: string;
  /** Normalised (`+905321234567`, `34 ABC 123`, `2026-11-13`). */
  value: string;
  /** As written. */
  raw: string;
  /** Where it is in the text (UTF-16 offsets, end exclusive). */
  start: number;
  end: number;
  kind: ExtractKind;
  ruleId: ExtractRuleId | null;
};
/** What `extractRequest` found. */
type ExtractResult = {
  /** The first match of each field, by the rules' priority. */
  fields: Record<string, ExtractedValue>;
  /** Every match, in the order of the text. */
  matches: ExtractedValue[];
  /** The text was longer than `LIMITS.extractText`; the rest was not read. */
  truncated: boolean;
};
/**
 * Who sends commercial messages, as every commercial message must say (Yönetmelik md. 8:
 * MERSİS number and trade name for a merchant, name and T.C. or tax number for a tradesman;
 * md. 9: how to refuse, free, on the same channel).
 */
type SenderProfile = {
  /** "Örnek Ltd. Şti. MERSİS: 0123456789012345". */
  identity: string;
  /** The refusal line of each channel ("RET yazıp 4609'a gönderin"). */
  optOut: Partial<Record<Channel, string>>;
};
/** What the service tells the program, inside the write's transaction. */
type CommunicationEvent =
  | {
      type: "queued";
      send: SendRecord;
    }
  | {
      type: "campaign-finished";
      campaignId: CampaignId;
    }
  | {
      type: "low-score";
      satisfaction: Satisfaction;
      task: TaskRef | null;
    };

export type {
  Audience,
  AudienceInput,
  AudienceSource,
  Campaign,
  CampaignInput,
  CampaignOrder,
  CampaignPlanDay,
  CampaignProblem,
  CampaignRecipient,
  CampaignRunResult,
  CampaignStatus,
  Channel,
  CommunicationEvent,
  ConsentPort,
  ConsentQuery,
  Direction,
  DispatchResult,
  EventDefinition,
  ExtractKind,
  ExtractResult,
  ExtractRule,
  ExtractRuleInput,
  ExtractRuleSpec,
  ExtractedValue,
  FireInput,
  Interaction,
  InteractionChannel,
  InteractionInput,
  InteractionQuery,
  MessageSender,
  OutboxPage,
  OutboxQuery,
  OutboxStatus,
  OutgoingMessage,
  PartyAudienceFilter,
  PartyRef,
  QueuedWhatsapp,
  Recipient,
  RecipientInput,
  RecipientStatus,
  RecipientType,
  RecordMeta,
  Satisfaction,
  SatisfactionInput,
  SatisfactionPatch,
  SatisfactionQuery,
  SatisfactionSummary,
  SendInput,
  SendOutcome,
  SendRecord,
  SendResult,
  SenderProfile,
  SkipReason,
  TaskPort,
  TaskRef,
  TaskRequest,
  Template,
  TemplateInput,
  TemplateKind,
  TemplateQuery,
  TemplateSubject,
  TemplateSubjectInfo,
  TemplateSyntax,
  TemplateVariable,
  TimelineEntry,
  TimelineQuery,
  Trigger,
  TriggerInput,
  WhatsappSpec,
};
