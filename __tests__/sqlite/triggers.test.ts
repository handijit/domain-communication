import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { TriggerId } from "../../lib/index";
import { setup, WORK_ORDER, WORK_ORDER_2 } from "../support/communication";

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
      validHours: null,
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
      validHours: 24,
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

  test("fires the triggers of an event whose status and condition match, once per event", () => {
    const { service, template, contact, events } = setup();
    template();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    const ready = service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      status: "ready",
      condition: 'amount > 100 ve kind = "kombi"',
      templateCode: "ready",
      channels: ["sms"],
      validHours: 24,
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
    const fire = (
      key: string,
      values: Record<string, number | string | null>
    ) =>
      service.fire({
        event: "workorder.work_order.transitioned",
        subjectType: "workorder.work_order",
        subjectId: WORK_ORDER,
        status: "ready",
        eventKey: key,
        values,
        data: { job: { no: "IE-1" } },
        recipients: [{ partyType: "party.contact", partyId: ali.id }],
      });
    const result = fire("t1", { amount: 15_000, kind: "KOMBİ" });
    expect(result.matched).toEqual([ready.id]);
    expect(result.problems).toEqual([]);
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.outcome).toMatchObject({
      status: "submitted",
      created: true,
      send: {
        triggerId: ready.id,
        sourceType: "workorder.work_order",
        sourceId: WORK_ORDER,
      },
    });
    expect(
      fire("t1", { amount: 15_000, kind: "kombi" }).outcomes[0]?.outcome
    ).toMatchObject({
      created: false,
    });
    expect(fire("t2", { amount: 5_000, kind: "kombi" }).matched).toEqual([]);
    expect(events.filter((event) => event.type === "queued")).toHaveLength(1);
  });

  test("a condition that cannot be evaluated is reported and sends nothing", () => {
    const { service, template, db } = setup();
    template();
    const trigger = service.saveTrigger({
      name: "Koşullu",
      event: "workorder.work_order.transitioned",
      condition: "amount > 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    const result = service.fire({
      event: "workorder.work_order.transitioned",
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER_2,
      eventKey: "k",
      values: { amount: 1.5 },
      recipients: [{ phone: "05321234567" }],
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
      service.fire({
        event: "workorder.work_order.transitioned",
        subjectType: "workorder.work_order",
        subjectId: WORK_ORDER_2,
        eventKey: "k2",
        recipients: [],
      }).problems
    ).toHaveLength(1);
  });

  test("a trigger without condition or status sends on every event; an unknown event is a mistake", () => {
    const { service, template } = setup();
    template({ code: "randevu", body: "Randevunuz alındı." });
    service.saveTrigger({
      name: "Randevu",
      event: "scheduling.appointment.created",
      templateCode: "randevu",
      channels: ["sms"],
    });
    const result = service.fire({
      event: "scheduling.appointment.created",
      subjectType: "takvim.appointment",
      subjectId: WORK_ORDER,
      eventKey: "r1",
      recipients: [{ phone: "05321234567" }, { name: "Adressiz" }],
    });
    expect(result.outcomes.map(({ outcome }) => outcome.status)).toEqual([
      "submitted",
      "skipped",
    ]);
    expect(() =>
      service.fire({
        event: "yok",
        subjectType: "a.b",
        subjectId: WORK_ORDER,
        eventKey: "x",
        recipients: [],
      })
    ).toThrow(TypeError);
    expect(() =>
      service.fire({
        event: "scheduling.appointment.created",
        subjectType: "a.b",
        subjectId: WORK_ORDER,
        eventKey: "",
        recipients: [],
      })
    ).toThrow(TypeError);
  });

  test("a service without events knows none", () => {
    const { service } = setup({ events: undefined });
    expect(() =>
      service.fire({
        event: "scheduling.appointment.created",
        subjectType: "a.b",
        subjectId: WORK_ORDER,
        eventKey: "x",
        recipients: [],
      })
    ).toThrow(/is not one of the service's events \(\)/);
  });
});
