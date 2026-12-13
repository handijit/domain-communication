import { DatabaseSync } from "node:sqlite";

import {
  migrateDataTables,
  migrateModule,
  moduleSchemaVersion,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  COMMUNICATION_MODULE,
  COMMUNICATION_SCHEMA_VERSION,
  COMMUNICATION_TABLES,
} from "../../lib/sqlite";

describe("COMMUNICATION_MODULE", () => {
  test("should declare the module an engine's migration chain takes, frozen", () => {
    expect(COMMUNICATION_MODULE.name).toBe("communication");
    expect(COMMUNICATION_MODULE.layer).toBe("domain");
    expect(COMMUNICATION_MODULE.after).toEqual([]);
    expect(COMMUNICATION_MODULE.tables).toEqual(
      Object.values(COMMUNICATION_TABLES)
    );
    expect(COMMUNICATION_MODULE.steps).toHaveLength(
      COMMUNICATION_SCHEMA_VERSION
    );
    expect(
      COMMUNICATION_MODULE.tables.every(
        (table) => table.prefix === "communication_"
      )
    ).toBe(true);
    for (const part of [
      COMMUNICATION_MODULE,
      COMMUNICATION_MODULE.tables,
      COMMUNICATION_MODULE.after,
    ])
      expect(Object.isFrozen(part)).toBe(true);
  });

  test("should bring a new file to the package's version with its steps", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(
      migrateModule(db, {
        name: COMMUNICATION_MODULE.name,
        steps: COMMUNICATION_MODULE.steps,
      })
    ).toEqual({ from: 0, to: COMMUNICATION_SCHEMA_VERSION });
    expect(moduleSchemaVersion(db, "communication")).toBe(
      COMMUNICATION_SCHEMA_VERSION
    );
    db.close();
  });
});
