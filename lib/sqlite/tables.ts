import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "communication_";

// The module's tables as `@handijitcom/data`'s table registry knows them (data contract §1, §14):
// the class of each, its columns with their types, and the fields folded into `search`. The
// store, the sync and the export archive read these declarations; the migration's one step
// (`COMMUNICATION_SCHEMA_SQL`) makes the same tables.

const template = defineTable({
  name: "communication_template",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", specName: "kod" },
    channel: { type: "text", specName: "kanal" },
    locale: { type: "text", specName: "dil" },
    variant_key: { type: "text", businessKey: true },
    name: { type: "text", specName: "ad" },
    syntax: { type: "text" },
    subject: { type: "text", nullable: true, specName: "konu" },
    body: { type: "text", specName: "metin" },
    html: { type: "text", nullable: true },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", nullable: true, specName: "aciklama" },
    subject_type: { type: "text", nullable: true, specName: "konu_turu" },
  },
  search: ["code", "name"],
  description:
    "A message template of one channel and language, a ready text the user copies or prints; code, channel and language are unique among live templates.",
});

const trigger = defineTable({
  name: "communication_trigger",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "ad" },
    event: { type: "text", specName: "tetikleyici" },
    status: { type: "text", nullable: true, specName: "durum" },
    stage: { type: "text", nullable: true, specName: "asama" },
    condition: { type: "text", nullable: true, specName: "kosul" },
    template_code: { type: "text", specName: "sablon_kod" },
    channels: { type: "json", specName: "kanallar" },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", nullable: true, specName: "aciklama" },
  },
  search: ["name", "event", "template_code"],
  description:
    "Which message the customer is to be told when a program reports an event (a status change), with an optional formula condition.",
});

const interaction = defineTable({
  name: "communication_interaction",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    party_type: { type: "text" },
    party_id: { type: "text", specName: "hesap_id" },
    subject_type: { type: "text", nullable: true, specName: "bagli_tablo" },
    subject_id: { type: "text", nullable: true, specName: "bagli_id" },
    channel: { type: "text", specName: "kanal" },
    direction: { type: "text", specName: "yon" },
    summary: { type: "text", specName: "ozet" },
    occurred_at: { type: "instant", specName: "zaman" },
    voids: {
      type: "id",
      nullable: true,
      references: "communication_interaction",
    },
    voided_by: {
      type: "id",
      nullable: true,
      link: true,
      references: "communication_interaction",
    },
    created_by: { type: "text", nullable: true },
  },
  search: ["summary"],
  description:
    "A call, visit, note or message on a person's card; a mistake is taken back by a correction row (`voided_by`, its bond column).",
});

const satisfaction = defineTable({
  name: "communication_satisfaction",
  prefix: PREFIX,
  class: "main",
  columns: {
    subject_type: { type: "text" },
    subject_id: { type: "text", specName: "is_emri_id" },
    subject_key: { type: "text", businessKey: true },
    party_type: { type: "text", nullable: true },
    party_id: { type: "text", nullable: true },
    score: { type: "integer", specName: "puan" },
    note: { type: "text", nullable: true, specName: "not" },
    channel: { type: "text", nullable: true, specName: "kanal" },
    recorded_at: { type: "instant", specName: "zaman" },
    task_type: { type: "text", nullable: true },
    task_id: { type: "text", nullable: true },
  },
  description:
    "The satisfaction score of a record (one per record); a low score opens a task through the program.",
});

const extractRule = defineTable({
  name: "communication_extract_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text" },
    field: { type: "text" },
    kind: { type: "text" },
    pattern: { type: "text", nullable: true },
    keywords: { type: "json" },
    value: { type: "text", nullable: true },
    priority: { type: "integer" },
    is_active: { type: "boolean" },
  },
  description:
    "A rule that fills a request's field from a pasted text: a phone, an e-mail, a plate, a date, words or a pattern.",
});

/** The module's tables, in the order a sync package carries them (referred-to first). */
const COMMUNICATION_TABLES = {
  template,
  trigger,
  interaction,
  satisfaction,
  extractRule,
  schema: schemaTable(PREFIX),
} as const;

export { COMMUNICATION_TABLES };
