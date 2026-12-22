import { describe, expect, test } from "vitest";

import {
  createCommunicationClient,
  createCommunicationDispatcher,
  hasErrors,
  COMMUNICATION_API_METHODS,
  COMMUNICATION_TEXTS,
  COMMUNICATION_WRITE_METHODS,
  communicationError,
  CommunicationError,
  isCommunicationError,
  reviveCommunicationError,
  toFieldIssues,
} from "../../lib/index";
import type { CommunicationApi } from "../../lib/index";
import { asCommunicationClient, createMemoryTasks } from "../../lib/testing";
import { setup } from "../support/communication";

describe("errors", () => {
  test("a refusal carries its Turkish sentence, code and fields", () => {
    const error = communicationError(
      COMMUNICATION_TEXTS,
      "duplicateTemplate",
      { code: "ready", channel: "SMS", locale: "tr" },
      { code: "x", channel: undefined }
    );
    expect(error).toBeInstanceOf(CommunicationError);
    expect(error.name).toBe("CommunicationError");
    expect(error.message).toBe("“ready” kodunun SMS (tr) şablonu zaten var.");
    expect(error.fields).toEqual([{ field: "code", message: "x" }]);
    expect(isCommunicationError(error)).toBe(true);
    expect(isCommunicationError(new Error("x"))).toBe(false);
    expect(hasErrors({ a: undefined })).toBe(false);
    expect(hasErrors({ a: "x" })).toBe(true);
    expect(toFieldIssues({ a: "x", b: undefined })).toEqual([
      { field: "a", message: "x" },
    ]);
    expect(
      communicationError(COMMUNICATION_TEXTS, "noContacts").fields
    ).toEqual([]);
    const revived = reviveCommunicationError({
      name: "CommunicationError",
      message: "m",
      code: "alreadyRated",
      fields: [],
      details: { a: 1 },
    } as never);
    expect(revived).toMatchObject({ code: "alreadyRated", details: { a: 1 } });
  });
});

describe("the data process's bridge", () => {
  test("every method of the service is listed; writes after reads", () => {
    const { service } = setup();
    const methods = Object.keys(service).filter(
      (name) =>
        typeof (service as Record<string, unknown>)[name] === "function" &&
        // Called inside a merge in the data process, never from a page.
        name !== "moveSubject"
    );
    expect([...COMMUNICATION_API_METHODS].sort()).toEqual(methods.sort());
    expect(COMMUNICATION_WRITE_METHODS[0]).toBe("saveTemplate");
    expect(COMMUNICATION_WRITE_METHODS).not.toContain("timeline");
  });

  test("a client over a dispatcher reads, writes and gets a refusal back as an CommunicationError", async () => {
    const { service, template } = setup();
    template();
    let readOnly = false;
    const dispatcher = createCommunicationDispatcher(
      service as CommunicationApi,
      {
        readOnly: () => readOnly,
      }
    );
    const client = createCommunicationClient((method, args) =>
      Promise.resolve(dispatcher(method, structuredClone(args)))
    );
    expect((await client.listTemplates()).total).toBe(1);
    await expect(client.getTemplate("yok" as never)).rejects.toBeInstanceOf(
      CommunicationError
    );
    readOnly = true;
    await expect(
      client.saveExtractRule({ name: "x", field: "x", kind: "phone" })
    ).rejects.toMatchObject({ code: "READ_ONLY" });
    const plain = createCommunicationDispatcher(service as CommunicationApi);
    await expect(plain("listTriggers", [])).resolves.toEqual({
      ok: true,
      value: [],
    });
  });

  test("the testing client reaches the service as a screen does, read-only too", async () => {
    const { service, template } = setup();
    template();
    const client = asCommunicationClient(service);
    expect((await client.listTemplates()).total).toBe(1);
    const readOnly = asCommunicationClient(service, { readOnly: () => true });
    await expect(
      readOnly.saveExtractRule({ name: "x", field: "x", kind: "phone" })
    ).rejects.toMatchObject({ code: "READ_ONLY" });
    expect(createMemoryTasks().open({} as never)?.type).toBe("reminder.task");
  });
});
