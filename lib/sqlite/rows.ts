import { fieldsOfParts, compileParts } from "@handijitcom/domain-communication";
import type {
  Channel,
  Direction,
  ExtractKind,
  ExtractRule,
  ExtractRuleId,
  Interaction,
  InteractionChannel,
  InteractionId,
  Satisfaction,
  SatisfactionId,
  Template,
  TemplateId,
  TemplateSyntax,
  Trigger,
  TriggerId,
} from "@handijitcom/domain-communication";

// The rows as SQLite gives them back, and the records the service answers with: booleans from
// 0 and 1, JSON columns parsed, the common columns in camel case.

type Meta = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
};

const meta = (row: Meta) => ({
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

type TemplateRow = Meta & {
  code: string;
  channel: Channel;
  locale: string;
  name: string;
  syntax: TemplateSyntax;
  subject: string | null;
  body: string;
  html: string | null;
  is_active: number;
  note: string | null;
  subject_type: string | null;
};

const toTemplate = (row: TemplateRow): Template => ({
  id: row.id as TemplateId,
  ...meta(row),
  code: row.code,
  channel: row.channel,
  locale: row.locale,
  name: row.name,
  syntax: row.syntax,
  subject: row.subject,
  body: row.body,
  html: row.html,
  isActive: row.is_active === 1,
  note: row.note,
  subjectType: row.subject_type,
  fields: fieldsOfParts(compileParts(row)),
});

type TriggerRow = Meta & {
  name: string;
  event: string;
  status: string | null;
  stage: string | null;
  condition: string | null;
  template_code: string;
  channels: string;
  is_active: number;
  note: string | null;
};

const toTrigger = (row: TriggerRow): Trigger => ({
  id: row.id as TriggerId,
  ...meta(row),
  name: row.name,
  event: row.event,
  status: row.status,
  stage: row.stage,
  condition: row.condition,
  templateCode: row.template_code,
  channels: JSON.parse(row.channels) as Channel[],
  isActive: row.is_active === 1,
  note: row.note,
});

type InteractionRow = Meta & {
  party_type: string;
  party_id: string;
  subject_type: string | null;
  subject_id: string | null;
  channel: InteractionChannel;
  direction: Direction;
  summary: string;
  occurred_at: string;
  voids: string | null;
  voided_by: string | null;
  created_by: string | null;
};

const toInteraction = (row: InteractionRow): Interaction => ({
  id: row.id as InteractionId,
  partyType: row.party_type,
  partyId: row.party_id,
  subjectType: row.subject_type,
  subjectId: row.subject_id,
  channel: row.channel,
  direction: row.direction,
  summary: row.summary,
  occurredAt: row.occurred_at,
  createdAt: row.created_at,
  createdBy: row.created_by,
  voids: row.voids as InteractionId | null,
  voidedBy: row.voided_by as InteractionId | null,
});

type SatisfactionRow = Meta & {
  subject_type: string;
  subject_id: string;
  party_type: string | null;
  party_id: string | null;
  score: number;
  note: string | null;
  channel: InteractionChannel | null;
  recorded_at: string;
  task_type: string | null;
  task_id: string | null;
};

const toSatisfaction = (row: SatisfactionRow): Satisfaction => ({
  id: row.id as SatisfactionId,
  ...meta(row),
  subjectType: row.subject_type,
  subjectId: row.subject_id,
  partyType: row.party_type,
  partyId: row.party_id,
  score: row.score,
  note: row.note,
  channel: row.channel,
  recordedAt: row.recorded_at,
  taskType: row.task_type,
  taskId: row.task_id,
});

type ExtractRuleRow = Meta & {
  name: string;
  field: string;
  kind: ExtractKind;
  pattern: string | null;
  keywords: string;
  value: string | null;
  priority: number;
  is_active: number;
};

const toExtractRule = (row: ExtractRuleRow): ExtractRule => ({
  id: row.id as ExtractRuleId,
  ...meta(row),
  name: row.name,
  field: row.field,
  kind: row.kind,
  pattern: row.pattern,
  keywords: JSON.parse(row.keywords) as string[],
  value: row.value,
  priority: row.priority,
  isActive: row.is_active === 1,
});

export { toExtractRule, toInteraction, toSatisfaction, toTemplate, toTrigger };
export type {
  ExtractRuleRow,
  InteractionRow,
  SatisfactionRow,
  TemplateRow,
  TriggerRow,
};
