import type { FormulaValues, VariableDeclaration } from "@handijitcom/formula";

import type {
  CHANNELS,
  DIRECTIONS,
  EXTRACT_KINDS,
  INTERACTION_CHANNELS,
  TEMPLATE_SYNTAXES,
} from "../shared/constants";
import type {
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  TemplateId,
  TriggerId,
} from "./ids";

/** SMS, WhatsApp or e-mail. */
type Channel = (typeof CHANNELS)[number];
/** The whole template language, or `{{name}}` placeholders only. */
type TemplateSyntax = (typeof TEMPLATE_SYNTAXES)[number];
/** Where an interaction happened. */
type InteractionChannel = (typeof INTERACTION_CHANNELS)[number];
/** Who started an interaction. */
type Direction = (typeof DIRECTIONS)[number];
/** What an extraction rule finds. */
type ExtractKind = (typeof EXTRACT_KINDS)[number];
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
 * A message template: one channel and one language of a ready text the user copies or prints
 * (`code`). The same code may have a template per channel and language; a trigger names the code.
 */
type Template = RecordMeta & {
  id: TemplateId;
  /** The message's code (`appointment_reminder`); unique with `channel` and `locale`. */
  code: string;
  channel: Channel;
  /** The language the text is written in (`tr`, `en`). */
  locale: string;
  name: string;
  syntax: TemplateSyntax;
  /** The e-mail's subject. */
  subject: string | null;
  /** The text: an SMS, a WhatsApp message or the e-mail's plain text. */
  body: string;
  /** The e-mail's HTML alternative. */
  html: string | null;
  isActive: boolean;
  note: string | null;
  /**
   * The kind of record the message is about (`membership.match`, `shift.definition`), one of the
   * service's `subjects`: the template reads that subject's variables (a match's opponent, a
   * shift's start), as `templateSubjects` lists them for the editor. Null: any message.
   */
  subjectType: string | null;
  /**
   * The fields the template reads (subject, text and HTML), each once, as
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
  /** Default `full`. */
  syntax?: TemplateSyntax;
  subject?: string | null;
  body: string;
  html?: string | null;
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
   * The variables, by their path in the data a template is rendered with (`match.opponent`,
   * `shift.start`);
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
 * An event a program reports (`matchTriggers`), as the program declares it to the service: its
 * label, the record type it is about, the statuses it may carry and the variables a trigger's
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
/** A status or event trigger: which message the customer is to be told when an event happens. */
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
  /** The message to tell (a template code). */
  templateCode: string;
  /** The channels the message is meant for, in order of preference. */
  channels: Channel[];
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
  /** Default true. */
  isActive?: boolean;
  note?: string | null;
};
/**
 * Whom a message is for. A party of `party.contact` with neither phone nor e-mail takes them
 * (and its name) from `@handijitcom/domain-party` through the service's `contacts` port.
 */
type RecipientInput = {
  partyType?: string | null;
  partyId?: string | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  /** The language the person reads; default `tr`. */
  locale?: string | null;
  /** The recipient's own template fields (`{{recipient.debt}}`). */
  data?: Readonly<Record<string, unknown>>;
};
/** A recipient as the service resolved it. */
type Recipient = {
  partyType: string | null;
  partyId: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  locale: string;
  data: Readonly<Record<string, unknown>>;
};
/** What `matchTriggers` takes: an event a program reports. */
type TriggerMatchInput = {
  /** A key of the service's `events`. */
  event: string;
  /** The status the record moved to, for a status trigger. */
  status?: string | null;
  /** The stage the record is in (or moved to), for a trigger that waits for a stage. */
  stage?: string | null;
  /** What a condition reads (the event's declared variables). */
  values?: FormulaValues;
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
/** One line of a person's card: an interaction or a satisfaction score. */
type TimelineEntry =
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
/** What the service tells the program, inside the write's transaction. */
type CommunicationEvent = {
  type: "low-score";
  satisfaction: Satisfaction;
  task: TaskRef | null;
};

export type {
  Channel,
  CommunicationEvent,
  Direction,
  EventDefinition,
  ExtractKind,
  ExtractResult,
  ExtractRule,
  ExtractRuleInput,
  ExtractRuleSpec,
  ExtractedValue,
  Interaction,
  InteractionChannel,
  InteractionInput,
  InteractionQuery,
  PartyRef,
  Recipient,
  RecipientInput,
  RecordMeta,
  Satisfaction,
  SatisfactionInput,
  SatisfactionPatch,
  SatisfactionQuery,
  SatisfactionSummary,
  TaskPort,
  TaskRef,
  TaskRequest,
  Template,
  TemplateInput,
  TemplateQuery,
  TemplateSubject,
  TemplateSubjectInfo,
  TemplateSyntax,
  TemplateVariable,
  TimelineEntry,
  TimelineQuery,
  Trigger,
  TriggerInput,
  TriggerMatchInput,
};
