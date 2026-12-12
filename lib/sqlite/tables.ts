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
    kind: { type: "text", specName: "tur" },
    syntax: { type: "text" },
    subject: { type: "text", nullable: true, specName: "konu" },
    body: { type: "text", specName: "metin" },
    html: { type: "text", nullable: true },
    whatsapp: { type: "json", nullable: true },
    valid_hours: {
      type: "integer",
      nullable: true,
      specName: "gecerlilik_saat",
    },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", nullable: true, specName: "aciklama" },
    subject_type: { type: "text", nullable: true, specName: "konu_turu" },
  },
  search: ["code", "name"],
  description:
    "A message template of one channel and language (informational or commercial); code, channel and language are unique among live templates.",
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
    valid_hours: {
      type: "integer",
      nullable: true,
      specName: "gecerlilik_saat",
    },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", nullable: true, specName: "aciklama" },
  },
  search: ["name", "event", "template_code"],
  description:
    "Which message goes when a program reports an event (a status change), with an optional formula condition.",
});

const audience = defineTable({
  name: "communication_audience",
  prefix: PREFIX,
  class: "main",
  columns: {
    name: { type: "text", specName: "ad" },
    source: { type: "text", specName: "kaynak" },
    filter: { type: "json", specName: "suzgec" },
    include: { type: "json", specName: "eklenenler" },
    exclude: { type: "json", specName: "cikarilanlar" },
    is_active: { type: "boolean", specName: "aktif" },
    note: { type: "text", nullable: true, specName: "aciklama" },
  },
  search: ["name"],
  description:
    "A broadcast list: a saved filter over a source of people, with people added or left out by hand.",
});

const campaign = defineTable({
  name: "communication_campaign",
  prefix: PREFIX,
  class: "main",
  merge: { kind: "owner-node", column: "owner_node" },
  columns: {
    name: { type: "text", specName: "ad" },
    template_code: { type: "text", specName: "sablon_kod" },
    audience_id: {
      type: "id",
      references: "communication_audience",
      specName: "liste_id",
    },
    channels: { type: "json", specName: "kanallar" },
    status: { type: "text", specName: "durum" },
    daily_cap: { type: "integer", specName: "gunluk_kapasite" },
    send_after: {
      type: "time-of-day",
      nullable: true,
      specName: "gonderim_saati",
    },
    business_days_only: { type: "boolean", specName: "yalniz_is_gunu" },
    data: { type: "json", specName: "degiskenler" },
    started_at: { type: "instant", nullable: true, specName: "baslangic" },
    finished_at: { type: "instant", nullable: true, specName: "bitis" },
    owner_node: { type: "text", nullable: true },
    note: { type: "text", nullable: true, specName: "aciklama" },
    recipient_order: { type: "text", specName: "siralama" },
    same_address_same_day: {
      type: "boolean",
      specName: "ayni_adres_ayni_gun",
    },
    recipients_version: { type: "integer" },
  },
  search: ["name"],
  description:
    "One message to a broadcast list, a daily capacity's worth a day; only the installation that started it sends it.",
});

const campaignRecipient = defineTable({
  name: "communication_campaign_recipient",
  prefix: PREFIX,
  class: "main",
  merge: { kind: "owner-node", column: "owner_node" },
  columns: {
    campaign_id: {
      type: "id",
      references: "communication_campaign",
      specName: "kampanya_id",
    },
    sequence: { type: "integer", specName: "sira" },
    party_type: { type: "text", nullable: true },
    party_id: { type: "text", nullable: true, specName: "kisi_id" },
    name: { type: "text", specName: "ad" },
    phone: { type: "text", nullable: true, specName: "telefon" },
    email: { type: "text", nullable: true, specName: "email" },
    recipient_type: { type: "text" },
    locale: { type: "text", specName: "dil" },
    data: { type: "json" },
    status: { type: "text", specName: "durum" },
    submitted_on: { type: "date", nullable: true, specName: "gonderim_gunu" },
    send_id: {
      type: "id",
      nullable: true,
      references: "communication_send",
      specName: "mesaj_id",
    },
    reason: { type: "text", nullable: true, specName: "neden" },
    owner_node: { type: "text" },
    region: { type: "text", nullable: true, specName: "bolge" },
    address_key: { type: "text", nullable: true, specName: "adres_anahtari" },
  },
  description:
    "A campaign's recipient in its sending order, the list frozen when the campaign starts.",
});

const send = defineTable({
  name: "communication_send",
  prefix: PREFIX,
  class: "main",
  merge: { kind: "owner-node", column: "owner_node" },
  columns: {
    idempotency_key: { type: "text", businessKey: true },
    channel: { type: "text", specName: "kanal" },
    to_address: { type: "text", specName: "alici" },
    recipient_type: { type: "text" },
    template_id: {
      type: "id",
      nullable: true,
      references: "communication_template",
      specName: "sablon_id",
    },
    template_code: { type: "text", nullable: true, specName: "sablon_kod" },
    trigger_id: {
      type: "id",
      nullable: true,
      references: "communication_trigger",
      specName: "tetikleyen",
    },
    campaign_id: {
      type: "id",
      nullable: true,
      references: "communication_campaign",
      specName: "kampanya_id",
    },
    party_type: { type: "text", nullable: true },
    party_id: { type: "text", nullable: true, specName: "kisi_id" },
    source_type: { type: "text", nullable: true, specName: "bagli_tablo" },
    source_id: { type: "text", nullable: true, specName: "bagli_id" },
    commercial: { type: "boolean", specName: "ticari_mi" },
    subject: { type: "text", nullable: true, specName: "konu" },
    body: { type: "text", specName: "metin" },
    html: { type: "text", nullable: true },
    whatsapp: { type: "json", nullable: true },
    valid_until: { type: "instant", nullable: true, specName: "gecerlilik" },
    status: { type: "text", specName: "durum" },
    status_detail: { type: "text", nullable: true },
    provider_ref: { type: "text", nullable: true },
    sent_at: { type: "instant", nullable: true },
    owner_node: { type: "text" },
    created_by: { type: "text", nullable: true },
  },
  description:
    "The outbox: a message, its address and what sent it (template, trigger, campaign, record); queued until the message add-on's sender takes it, and sent only by the installation that queued it.",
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
  audience,
  campaign,
  send,
  campaignRecipient,
  interaction,
  satisfaction,
  extractRule,
  schema: schemaTable(PREFIX),
} as const;

export { COMMUNICATION_TABLES };
