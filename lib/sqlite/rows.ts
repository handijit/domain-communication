import { fieldsOfParts, compileParts } from "@handijitcom/domain-communication";
import type {
  Audience,
  AudienceId,
  Campaign,
  CampaignId,
  CampaignOrder,
  CampaignRecipient,
  CampaignRecipientId,
  CampaignStatus,
  Channel,
  ExtractKind,
  ExtractRule,
  ExtractRuleId,
  Interaction,
  InteractionChannel,
  InteractionId,
  PartyRef,
  RecipientStatus,
  Satisfaction,
  SatisfactionId,
  SendId,
  SendRecord,
  Template,
  TemplateId,
  TemplateKind,
  TemplateSyntax,
  Trigger,
  TriggerId,
  WhatsappSpec,
  Direction,
  OutboxStatus,
  RecipientType,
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
  kind: TemplateKind;
  syntax: TemplateSyntax;
  subject: string | null;
  body: string;
  html: string | null;
  whatsapp: string | null;
  valid_hours: number | null;
  is_active: number;
  note: string | null;
  subject_type: string | null;
};

const toTemplate = (row: TemplateRow): Template => {
  const whatsapp =
    row.whatsapp === null ? null : (JSON.parse(row.whatsapp) as WhatsappSpec);
  const parts = {
    channel: row.channel,
    syntax: row.syntax,
    subject: row.subject,
    body: row.body,
    html: row.html,
    whatsapp,
  };
  return {
    id: row.id as TemplateId,
    ...meta(row),
    code: row.code,
    channel: row.channel,
    locale: row.locale,
    name: row.name,
    kind: row.kind,
    syntax: row.syntax,
    subject: row.subject,
    body: row.body,
    html: row.html,
    whatsapp,
    validHours: row.valid_hours,
    isActive: row.is_active === 1,
    note: row.note,
    subjectType: row.subject_type,
    fields: fieldsOfParts(compileParts(parts)),
  };
};

type TriggerRow = Meta & {
  name: string;
  event: string;
  status: string | null;
  stage: string | null;
  condition: string | null;
  template_code: string;
  channels: string;
  valid_hours: number | null;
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
  validHours: row.valid_hours,
  isActive: row.is_active === 1,
  note: row.note,
});

type AudienceRow = Meta & {
  name: string;
  source: string;
  filter: string;
  include: string;
  exclude: string;
  is_active: number;
  note: string | null;
};

const toAudience = (row: AudienceRow): Audience => ({
  id: row.id as AudienceId,
  ...meta(row),
  name: row.name,
  source: row.source,
  filter: JSON.parse(row.filter) as Record<string, unknown>,
  include: JSON.parse(row.include) as PartyRef[],
  exclude: JSON.parse(row.exclude) as PartyRef[],
  isActive: row.is_active === 1,
  note: row.note,
});

type CampaignRow = Meta & {
  name: string;
  template_code: string;
  audience_id: string;
  channels: string;
  status: CampaignStatus;
  daily_cap: number;
  send_after: string | null;
  business_days_only: number;
  data: string;
  started_at: string | null;
  finished_at: string | null;
  owner_node: string | null;
  note: string | null;
  recipient_order: CampaignOrder;
  same_address_same_day: number;
};

const toCampaign = (
  row: CampaignRow,
  counts: Record<RecipientStatus, number>
): Campaign => ({
  id: row.id as CampaignId,
  ...meta(row),
  name: row.name,
  templateCode: row.template_code,
  audienceId: row.audience_id as AudienceId,
  channels: JSON.parse(row.channels) as Channel[],
  status: row.status,
  dailyCap: row.daily_cap,
  sendAfter: row.send_after,
  businessDaysOnly: row.business_days_only === 1,
  orderBy: row.recipient_order,
  sameAddressSameDay: row.same_address_same_day === 1,
  data: JSON.parse(row.data) as Record<string, unknown>,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  ownerNode: row.owner_node,
  note: row.note,
  counts,
});

type CampaignRecipientRow = Meta & {
  campaign_id: string;
  sequence: number;
  party_type: string | null;
  party_id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  recipient_type: RecipientType;
  locale: string;
  data: string;
  status: RecipientStatus;
  submitted_on: string | null;
  send_id: string | null;
  reason: string | null;
  region: string | null;
  address_key: string | null;
};

const toCampaignRecipient = (row: CampaignRecipientRow): CampaignRecipient => ({
  id: row.id as CampaignRecipientId,
  ...meta(row),
  campaignId: row.campaign_id as CampaignId,
  sequence: row.sequence,
  partyType: row.party_type,
  partyId: row.party_id,
  name: row.name,
  phone: row.phone,
  email: row.email,
  region: row.region,
  addressKey: row.address_key,
  status: row.status,
  submittedOn: row.submitted_on,
  sendId: row.send_id as SendId | null,
  reason: row.reason,
});

type SendRow = Meta & {
  idempotency_key: string;
  channel: Channel;
  to_address: string;
  recipient_type: RecipientType;
  template_id: string | null;
  template_code: string | null;
  trigger_id: string | null;
  campaign_id: string | null;
  party_type: string | null;
  party_id: string | null;
  source_type: string | null;
  source_id: string | null;
  commercial: number;
  subject: string | null;
  body: string;
  html: string | null;
  whatsapp: string | null;
  valid_until: string | null;
  status: OutboxStatus;
  status_detail: string | null;
  provider_ref: string | null;
  sent_at: string | null;
  owner_node: string;
  created_by: string | null;
};

const toSend = (row: SendRow): SendRecord => ({
  id: row.id as SendId,
  ...meta(row),
  idempotencyKey: row.idempotency_key,
  channel: row.channel,
  to: row.to_address,
  recipientType: row.recipient_type,
  templateId: row.template_id as TemplateId | null,
  templateCode: row.template_code,
  triggerId: row.trigger_id as TriggerId | null,
  campaignId: row.campaign_id as CampaignId | null,
  partyType: row.party_type,
  partyId: row.party_id,
  sourceType: row.source_type,
  sourceId: row.source_id,
  commercial: row.commercial === 1,
  subject: row.subject,
  text: row.body,
  html: row.html,
  whatsapp:
    row.whatsapp === null
      ? null
      : (JSON.parse(row.whatsapp) as SendRecord["whatsapp"]),
  validUntil: row.valid_until,
  status: row.status,
  statusDetail: row.status_detail,
  providerRef: row.provider_ref,
  sentAt: row.sent_at,
  ownerNode: row.owner_node,
  createdBy: row.created_by,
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

export {
  toAudience,
  toCampaign,
  toCampaignRecipient,
  toExtractRule,
  toInteraction,
  toSatisfaction,
  toSend,
  toTemplate,
  toTrigger,
};
export type {
  AudienceRow,
  CampaignRecipientRow,
  CampaignRow,
  ExtractRuleRow,
  InteractionRow,
  SatisfactionRow,
  SendRow,
  TemplateRow,
  TriggerRow,
};
