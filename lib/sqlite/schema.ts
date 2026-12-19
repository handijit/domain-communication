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
const BOOLEAN = (column: string): string =>
  `${column} INTEGER NOT NULL DEFAULT 1 CHECK (${column} IN (0, 1))`;

/**
 * The module's tables, in one step (first release: no earlier file to carry).
 *
 * - Main tables carry the common columns: a UUIDv7 `id`, `version`, ISO 8601 `created_at` and
 *   `updated_at`, and `deleted_at`. Unique keys hold among live rows only and never use
 *   `COLLATE NOCASE`: a template's `variant_key` (code, channel and language), a satisfaction
 *   score's `subject_key` (one per record).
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
  syntax TEXT NOT NULL CHECK (syntax IN ('full', 'fields')),
  subject TEXT,
  body TEXT NOT NULL,
  html TEXT,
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
  ${BOOLEAN("is_active")},
  note TEXT,
  ${SEARCH_COLUMN_SQL}
);
CREATE INDEX communication_trigger_event_idx ON communication_trigger (event) WHERE deleted_at IS NULL;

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
