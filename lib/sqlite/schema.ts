import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { COMMUNICATION_TABLES } from "./tables";

const CHANNEL = "('sms', 'whatsapp', 'email')";
const HOURS = "CHECK (valid_hours IS NULL OR valid_hours BETWEEN 1 AND 744)";
const BOOLEAN = (column: string): string =>
  `${column} INTEGER NOT NULL DEFAULT 1 CHECK (${column} IN (0, 1))`;

/**
 * The module's tables, in one step (first release: no earlier file to carry).
 *
 * - Main tables carry the common columns: a UUIDv7 `id`, `version`, ISO 8601 `created_at` and
 *   `updated_at`, and `deleted_at`. Unique keys hold among live rows only and never use
 *   `COLLATE NOCASE`: a template's `variant_key` (code, channel and language), a message's
 *   `idempotency_key`, a satisfaction score's `subject_key` (one per record).
 * - `communication_campaign`, `communication_campaign_recipient` and `communication_send` (the
 *   outbox) are written by the installation that owns them (`owner_node`): another one shows them
 *   and never sends them. A campaign's `recipients_version` counts the writes of its recipients,
 *   so a change of them moves the campaign's optimistic lock.
 * - The ledger `communication_interaction` is only ever added to; its bond column is `voided_by`
 *   (the correction that took it back).
 * - Polymorphic references are `<role>_type` + `<role>_id` (`party.contact`, `workorder.work_order`).
 */
const COMMUNICATION_SCHEMA_SQL = `
CREATE TABLE communication_template (
  ${COMMON_COLUMNS_SQL},
  code TEXT NOT NULL CHECK (length(code) BETWEEN 1 AND 40),
  channel TEXT NOT NULL CHECK (channel IN ${CHANNEL}),
  locale TEXT NOT NULL,
  variant_key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('informational', 'commercial')),
  syntax TEXT NOT NULL CHECK (syntax IN ('full', 'fields')),
  subject TEXT,
  body TEXT NOT NULL,
  html TEXT,
  whatsapp TEXT,
  valid_hours INTEGER ${HOURS},
  ${BOOLEAN("is_active")},
  note TEXT,
  subject_type TEXT,
  ${SEARCH_COLUMN_SQL}
);
CREATE UNIQUE INDEX communication_template_variant_idx ON communication_template (variant_key)
  WHERE deleted_at IS NULL;
CREATE INDEX communication_template_code_idx ON communication_template (code) WHERE deleted_at IS NULL;
CREATE INDEX communication_template_subject_idx ON communication_template (subject_type)
  WHERE deleted_at IS NULL;

CREATE TABLE communication_trigger (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  event TEXT NOT NULL,
  status TEXT,
  stage TEXT,
  condition TEXT,
  template_code TEXT NOT NULL,
  channels TEXT NOT NULL DEFAULT '[]',
  valid_hours INTEGER ${HOURS},
  ${BOOLEAN("is_active")},
  note TEXT,
  ${SEARCH_COLUMN_SQL}
);
CREATE INDEX communication_trigger_event_idx ON communication_trigger (event) WHERE deleted_at IS NULL;

CREATE TABLE communication_audience (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  filter TEXT NOT NULL DEFAULT '{}',
  include TEXT NOT NULL DEFAULT '[]',
  exclude TEXT NOT NULL DEFAULT '[]',
  ${BOOLEAN("is_active")},
  note TEXT,
  ${SEARCH_COLUMN_SQL}
);

CREATE TABLE communication_campaign (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  template_code TEXT NOT NULL,
  audience_id TEXT NOT NULL REFERENCES communication_audience (id),
  channels TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('draft', 'running', 'paused', 'done', 'cancelled')),
  daily_cap INTEGER NOT NULL CHECK (daily_cap BETWEEN 1 AND 100000),
  send_after TEXT,
  business_days_only INTEGER NOT NULL DEFAULT 0 CHECK (business_days_only IN (0, 1)),
  data TEXT NOT NULL DEFAULT '{}',
  started_at TEXT,
  finished_at TEXT,
  owner_node TEXT,
  note TEXT,
  recipient_order TEXT NOT NULL DEFAULT 'name' CHECK (recipient_order IN ('name', 'region')),
  same_address_same_day INTEGER NOT NULL DEFAULT 0 CHECK (same_address_same_day IN (0, 1)),
  recipients_version INTEGER NOT NULL DEFAULT 0 CHECK (recipients_version >= 0),
  ${SEARCH_COLUMN_SQL}
);
CREATE INDEX communication_campaign_status_idx ON communication_campaign (status) WHERE deleted_at IS NULL;

CREATE TABLE communication_send (
  ${COMMON_COLUMNS_SQL},
  idempotency_key TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ${CHANNEL}),
  to_address TEXT NOT NULL CHECK (length(to_address) BETWEEN 1 AND 320),
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('BIREYSEL', 'TACIR')),
  template_id TEXT REFERENCES communication_template (id),
  template_code TEXT,
  trigger_id TEXT REFERENCES communication_trigger (id),
  campaign_id TEXT REFERENCES communication_campaign (id),
  party_type TEXT,
  party_id TEXT,
  source_type TEXT,
  source_id TEXT,
  commercial INTEGER NOT NULL DEFAULT 0 CHECK (commercial IN (0, 1)),
  subject TEXT,
  body TEXT NOT NULL,
  html TEXT,
  whatsapp TEXT,
  valid_until TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'cancelled', 'expired', 'no_consent')),
  status_detail TEXT,
  provider_ref TEXT,
  sent_at TEXT,
  owner_node TEXT NOT NULL,
  created_by TEXT,
  CHECK ((party_type IS NULL) = (party_id IS NULL)),
  CHECK ((source_type IS NULL) = (source_id IS NULL)),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);
CREATE UNIQUE INDEX communication_send_key_idx ON communication_send (idempotency_key)
  WHERE deleted_at IS NULL;
CREATE INDEX communication_send_queue_idx ON communication_send (owner_node, status, created_at)
  WHERE deleted_at IS NULL;
CREATE INDEX communication_send_party_idx ON communication_send (party_type, party_id, created_at);
CREATE INDEX communication_send_source_idx ON communication_send (source_type, source_id);
CREATE INDEX communication_send_campaign_idx ON communication_send (campaign_id);

CREATE TABLE communication_campaign_recipient (
  ${COMMON_COLUMNS_SQL},
  campaign_id TEXT NOT NULL REFERENCES communication_campaign (id),
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  party_type TEXT,
  party_id TEXT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('BIREYSEL', 'TACIR')),
  locale TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('pending', 'submitted', 'skipped')),
  submitted_on TEXT,
  send_id TEXT REFERENCES communication_send (id),
  reason TEXT,
  owner_node TEXT NOT NULL,
  region TEXT,
  address_key TEXT,
  CHECK ((party_type IS NULL) = (party_id IS NULL))
);
CREATE INDEX communication_campaign_recipient_order_idx
  ON communication_campaign_recipient (campaign_id, status, sequence);

CREATE TABLE communication_interaction (
  ${COMMON_COLUMNS_SQL},
  party_type TEXT NOT NULL,
  party_id TEXT NOT NULL,
  subject_type TEXT,
  subject_id TEXT,
  channel TEXT NOT NULL
    CHECK (channel IN ('phone', 'sms', 'whatsapp', 'email', 'visit', 'note', 'other')),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  summary TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  voids TEXT REFERENCES communication_interaction (id),
  voided_by TEXT REFERENCES communication_interaction (id),
  created_by TEXT,
  ${SEARCH_COLUMN_SQL},
  CHECK ((subject_type IS NULL) = (subject_id IS NULL))
);
CREATE INDEX communication_interaction_party_idx
  ON communication_interaction (party_type, party_id, occurred_at);
CREATE INDEX communication_interaction_subject_idx
  ON communication_interaction (subject_type, subject_id);

CREATE TABLE communication_satisfaction (
  ${COMMON_COLUMNS_SQL},
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  party_type TEXT,
  party_id TEXT,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  note TEXT,
  channel TEXT,
  recorded_at TEXT NOT NULL,
  task_type TEXT,
  task_id TEXT,
  CHECK ((party_type IS NULL) = (party_id IS NULL))
);
CREATE UNIQUE INDEX communication_satisfaction_subject_idx ON communication_satisfaction (subject_key)
  WHERE deleted_at IS NULL;
CREATE INDEX communication_satisfaction_party_idx ON communication_satisfaction (party_type, party_id);
CREATE INDEX communication_satisfaction_recorded_idx ON communication_satisfaction (recorded_at);

CREATE TABLE communication_extract_rule (
  ${COMMON_COLUMNS_SQL},
  name TEXT NOT NULL,
  field TEXT NOT NULL,
  kind TEXT NOT NULL
    CHECK (kind IN ('phone', 'email', 'plate', 'date', 'keyword', 'pattern')),
  pattern TEXT,
  keywords TEXT NOT NULL DEFAULT '[]',
  value TEXT,
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN -1000 AND 1000),
  ${BOOLEAN("is_active")}
);
`;

/** The steps, in order: step `n` takes the tables from version `n - 1` to `n`. */
const COMMUNICATION_SCHEMA_STEPS: readonly ModuleStep[] = Object.freeze([
  COMMUNICATION_SCHEMA_SQL,
]);

/** The version this package's service expects. */
const COMMUNICATION_SCHEMA_VERSION = COMMUNICATION_SCHEMA_STEPS.length;

/** Options of `migrateCommunicationSchema`. */
type MigrateCommunicationOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `COMMUNICATION_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `communication_schema`), inside one transaction.
 * Idempotent. Call it from a step of the host's migration chain after `migrateDataTables`,
 * never on its own at start-up. A database newer than this package throws data's
 * `SchemaTooNewError` instead of being changed.
 */
const migrateCommunicationSchema = (
  db: SqlConnection,
  { transaction }: MigrateCommunicationOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "communication",
    steps: COMMUNICATION_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/** The version of the module's tables in `db` (0: none). Reads only. */
const communicationSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "communication");

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`, ORTAK §8): every engine declares it from here, so its name, layer, tables
 * and steps never drift between engines. It references no other module's tables (`after` is
 * empty).
 */
const COMMUNICATION_MODULE = Object.freeze({
  name: "communication",
  layer: "domain",
  tables: Object.freeze(Object.values(COMMUNICATION_TABLES)),
  steps: COMMUNICATION_SCHEMA_STEPS,
  after: Object.freeze([]),
} as const);

export {
  COMMUNICATION_MODULE,
  COMMUNICATION_SCHEMA_SQL,
  COMMUNICATION_SCHEMA_STEPS,
  COMMUNICATION_SCHEMA_VERSION,
  communicationSchemaVersion,
  migrateCommunicationSchema,
};
export type { MigrateCommunicationOptions };
