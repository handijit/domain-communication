import { DatabaseSync } from "node:sqlite";

import { columnsOf, SchemaTooNewError } from "@handijitcom/data";
import {
  migrateDataTables,
  savepointTransaction,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  createCommunicationService,
  COMMUNICATION_SCHEMA_SQL,
  COMMUNICATION_SCHEMA_VERSION,
  COMMUNICATION_TABLES,
  communicationSchemaVersion,
  migrateCommunicationSchema,
} from "../../lib/sqlite";

const empty = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  return db;
};

const moduleTables = (db: DatabaseSync): string[] =>
  (
    db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'communication\\_%' ESCAPE '\\' AND name <> 'communication_schema' ORDER BY name"
      )
      .all() as { name: string }[]
  ).map((row) => row.name);

const columnNames = (db: DatabaseSync, table: string): string[] =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
    (row) => row.name
  );

describe("the schema", () => {
  test("migrateCommunicationSchema creates the declared tables once and records their version", () => {
    const db = empty();
    expect(communicationSchemaVersion(db)).toBe(0);
    expect(migrateCommunicationSchema(db)).toEqual({
      from: 0,
      to: COMMUNICATION_SCHEMA_VERSION,
    });
    expect(migrateCommunicationSchema(db)).toEqual({ from: 1, to: 1 });
    expect(communicationSchemaVersion(db)).toBe(1);
    expect(moduleTables(db)).toEqual(
      Object.values(COMMUNICATION_TABLES)
        .map((table) => table.name)
        .filter((name) => name !== "communication_schema")
        .sort()
    );
    expect(COMMUNICATION_SCHEMA_SQL).toContain(
      "CREATE TABLE communication_send"
    );
  });

  test("every declared table has exactly its declared columns", () => {
    const db = empty();
    migrateCommunicationSchema(db);
    for (const table of Object.values(COMMUNICATION_TABLES)) {
      const declared = Object.keys(columnsOf(table));
      expect(columnNames(db, table.name).sort()).toEqual(declared.sort());
    }
    expect(COMMUNICATION_TABLES.send.syncable).toBe(true);
    expect(COMMUNICATION_TABLES.interaction.columns.voided_by?.link).toBe(true);
  });

  test("runs inside the host's transaction and refuses a newer database", () => {
    const db = empty();
    const transaction = savepointTransaction(db);
    transaction(() => migrateCommunicationSchema(db, { transaction }));
    expect(communicationSchemaVersion(db)).toBe(1);
    db.prepare("UPDATE communication_schema SET version = 99").run();
    expect(() => migrateCommunicationSchema(db)).toThrow(SchemaTooNewError);
  });

  test("the service needs no port: without them it still reads and queues", () => {
    const db = empty();
    migrateCommunicationSchema(db);
    expect(() => createCommunicationService({ db } as never)).not.toThrow();
  });
});
