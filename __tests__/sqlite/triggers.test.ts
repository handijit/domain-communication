import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { TriggerId } from "../../lib/index";
import { setup } from "../support/communication";

const fieldsOf = (fn: () => unknown): Record<string, string> => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return Object.fromEntries(
      error.fields.map(({ field, message }) => [field, message])
    );
  }
  throw new Error("expected a refusal");
};

describe("triggers", () => {
  test("saves, changes, lists and removes a trigger", () => {
    const { service } = setup();
    const saved = service.saveTrigger({
      name: "  Hazır  ",
      event: "workorder.work_order.transitioned",
      status: "ready",
      condition: "amount > 100",
      templateCode: "ready",
      channels: ["sms", "email"],
      note: " ",
    });
    expect(saved).toMatchObject({
      name: "Hazır",
      status: "ready",
      condition: "amount > 100",
      channels: ["sms", "email"],
      isActive: true,
      note: null,
      version: 1,
    });
    const changed = service.saveTrigger({
      id: saved.id,
      version: 1,
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["whatsapp"],
      isActive: false,
    });
    expect(changed).toMatchObject({
      status: null,
      condition: null,
      isActive: false,
      version: 2,
    });
    const other = service.saveTrigger({
      name: "Randevu",
      event: "scheduling.appointment.created",
      templateCode: "randevu",
      channels: ["sms"],
    });
    expect(service.listTriggers().map((t) => t.id)).toEqual([
      other.id,
      changed.id,
    ]);
    expect(
      service.listTriggers({ event: "scheduling.appointment.created" })
    ).toEqual([other]);
    expect(service.listTriggers({ active: false })).toEqual([changed]);
    expect(service.listTriggers({ query: "randevu" })).toEqual([other]);
    service.removeTrigger(other.id, other.version);
    expect(() => service.getTrigger(other.id)).toThrow(
      expect.objectContaining({
        details: expect.objectContaining({ reason: "triggerNotFound" }),
      })
    );
    expect(() => service.getTrigger("x" as TriggerId)).toThrow(
      expect.objectContaining({
        details: expect.objectContaining({ reason: "triggerNotFound" }),
      })
    );
  });

  test("refuses an unknown event, a status the event does not carry and a broken condition", () => {
    const { service } = setup();
    expect(
      fieldsOf(() =>
        service.saveTrigger({
          name: "x",
          event: "yok",
          templateCode: "ready",
          channels: ["sms"],
        })
      )
    ).toEqual({ event: "“yok” olayı bu programda tanımlı değil." });
    expect(
      fieldsOf(() =>
        service.saveTrigger({
          name: "x",
          event: "workorder.work_order.transitioned",
          status: "uydurma",
          condition: "amount >",
          templateCode: "ready",
          channels: ["sms"],
        })
      )
    ).toEqual({
      status: "Bu olay “uydurma” durumunu bilmiyor.",
      condition: expect.stringMatching(/^Koşul okunamadı: /),
    });
  });

  test("matches the active triggers of an event whose status and condition hold", () => {
    const { service } = setup();
    const ready = service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      status: "ready",
      condition: 'amount > 100 ve kind = "kombi"',
      templateCode: "ready",
      channels: ["sms"],
    });
    service.saveTrigger({
      name: "Her durum",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["sms"],
      isActive: false,
    });
    service.saveTrigger({
      name: "Kapandı",
      event: "workorder.work_order.transitioned",
      status: "closed",
      templateCode: "ready",
      channels: ["sms"],
    });
    const match = (values: Record<string, number | string | null>) =>
      service.matchTriggers({
        event: "workorder.work_order.transitioned",
        status: "ready",
        values,
      });
    const result = match({ amount: 15_000, kind: "KOMBİ" });
    expect(result.matched).toEqual([ready]);
    expect(result.problems).toEqual([]);
    expect(match({ amount: 5_000, kind: "kombi" }).matched).toEqual([]);
  });

  test("a condition that cannot be evaluated is reported and matches nothing", () => {
    const { service, db } = setup();
    const trigger = service.saveTrigger({
      name: "Koşullu",
      event: "workorder.work_order.transitioned",
      condition: "amount > 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    const result = service.matchTriggers({
      event: "workorder.work_order.transitioned",
      values: { amount: 1.5 },
    });
    expect(result.matched).toEqual([]);
    expect(result.problems).toEqual([
      { triggerId: trigger.id, message: expect.any(String) },
    ]);
    // A condition saved under an older event declaration that no longer compiles.
    db.prepare(
      "UPDATE communication_trigger SET condition = 'eski > 1' WHERE id = ?"
    ).run(trigger.id);
    expect(
      service.matchTriggers({ event: "workorder.work_order.transitioned" })
        .problems
    ).toHaveLength(1);
  });

  test("a trigger without condition or status matches every event; an unknown event is a mistake", () => {
    const { service } = setup();
    const trigger = service.saveTrigger({
      name: "Randevu",
      event: "scheduling.appointment.created",
      templateCode: "randevu",
      channels: ["sms"],
    });
    expect(
      service.matchTriggers({ event: "scheduling.appointment.created" })
    ).toEqual({ matched: [trigger], problems: [] });
    expect(() => service.matchTriggers({ event: "yok" })).toThrow(TypeError);
  });

  test("a service without events knows none", () => {
    const { service } = setup({ events: undefined });
    expect(() =>
      service.matchTriggers({ event: "scheduling.appointment.created" })
    ).toThrow(/is not one of the service's events \(\)/);
  });
});
