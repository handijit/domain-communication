import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type {
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
} from "../../lib/index";
import { NOW, setup, WORK_ORDER, WORK_ORDER_2 } from "../support/communication";

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return {
      code: String(error.details.reason ?? error.code),
      fields: Object.fromEntries(error.fields.map((f) => [f.field, f.message])),
    };
  }
  throw new Error("expected a refusal");
};

const ALI = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c01";
const VELI = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c02";

describe("interactions", () => {
  test("records, lists and takes back an interaction with a correction row", () => {
    const { service } = setup();
    const call = service.recordInteraction({
      partyType: "party.contact",
      partyId: ALI,
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      channel: "phone",
      direction: "in",
      summary: "  Kombi su akıtıyor  ",
    });
    expect(call).toMatchObject({
      summary: "Kombi su akıtıyor",
      occurredAt: expect.stringMatching(/^2026-11-12T07:00/),
      createdBy: "ayse",
      voids: null,
      voidedBy: null,
    });
    const visit = service.recordInteraction({
      partyType: "party.contact",
      partyId: ALI,
      channel: "visit",
      direction: "out",
      summary: "Keşif",
      occurredAt: "2026-11-10T08:00:00.000Z",
    });
    service.recordInteraction({
      partyType: "party.contact",
      partyId: VELI,
      channel: "note",
      direction: "out",
      summary: "Başka",
    });
    expect(
      service
        .listInteractions({ partyType: "party.contact", partyId: ALI })
        .rows.map((i) => i.id)
    ).toEqual([call.id, visit.id]);
    const correction = service.voidInteraction(visit.id, " yanlış kişi ");
    expect(correction).toMatchObject({
      voids: visit.id,
      channel: "note",
      summary: "Düzeltme: yanlış kişi",
      partyId: ALI,
    });
    expect(service.listInteractions({ partyId: ALI }).total).toBe(1);
    expect(
      service.listInteractions({ partyId: ALI, includeVoided: true }).total
    ).toBe(3);
    expect(
      service.listInteractions({
        subjectType: "workorder.work_order",
        subjectId: WORK_ORDER,
      }).total
    ).toBe(1);
    expect(service.listInteractions().total).toBe(2);
    expect(service.listInteractions({ limit: 1 }).rows).toHaveLength(1);
    expect(refusal(() => service.voidInteraction(visit.id, "x")).code).toBe(
      "alreadyVoided"
    );
    expect(
      refusal(() => service.voidInteraction(correction.id, "x")).code
    ).toBe("alreadyVoided");
    expect(refusal(() => service.voidInteraction(call.id, " ")).fields).toEqual(
      { reason: "Bu alan zorunludur." }
    );
    expect(
      refusal(() => service.voidInteraction("q" as InteractionId, "x")).code
    ).toBe("interactionNotFound");
  });

  test("refuses an interaction without its person or with a broken field", () => {
    const { service } = setup();
    expect(
      refusal(() =>
        service.recordInteraction({
          partyType: "cari",
          partyId: "x",
          subjectType: "workorder.work_order",
          channel: "fax" as never,
          direction: "up" as never,
          summary: "",
          occurredAt: "dün",
        })
      ).fields
    ).toEqual({
      partyType: "Kayıt türü “paket.varlik” biçiminde olmalı.",
      partyId: "Geçerli bir kayıt kimliği değil.",
      subjectId: "Geçerli bir kayıt kimliği değil.",
      channel: "Geçerli bir seçim yapın.",
      direction: "Geçerli bir seçim yapın.",
      summary: "Bu alan zorunludur.",
      occurredAt: "Geçerli bir zaman değil.",
    });
  });
});

describe("the person's card", () => {
  test("shows messages with what sent them, interactions and scores, newest first", () => {
    const { service, template, contact, setNow } = setup();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    template();
    service.recordInteraction({
      partyType: "party.contact",
      partyId: ali.id,
      channel: "phone",
      direction: "in",
      summary: "Arıza",
    });
    setNow(NOW + 60_000);
    service.send({
      templateCode: "ready",
      recipients: [{ partyType: "party.contact", partyId: ali.id }],
      data: { job: { no: "1" } },
      idempotencyKey: "a",
    });
    setNow(NOW + 120_000);
    service.recordSatisfaction({
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      partyType: "party.contact",
      partyId: ali.id,
      score: 5,
    });
    const card = service.timeline({
      partyType: "party.contact",
      partyId: ali.id,
    });
    expect(card.map((entry) => entry.kind)).toEqual([
      "satisfaction",
      "message",
      "interaction",
    ]);
    expect(card[1]).toMatchObject({
      kind: "message",
      message: { templateCode: "ready", status: "queued", to: "+905321234567" },
    });
    expect(
      service.timeline({
        partyType: "party.contact",
        partyId: ali.id,
        limit: 1,
      })
    ).toHaveLength(1);
    const older = service.timeline({
      partyType: "party.contact",
      partyId: ali.id,
      before: card[1]?.at as string,
    });
    expect(older.map((entry) => entry.kind)).toEqual(["interaction"]);
    expect(
      service.timeline({ partyType: "party.contact", partyId: VELI })
    ).toEqual([]);
  });

  test("two entries of the same instant keep a stable order", () => {
    const { service } = setup();
    for (const summary of ["bir", "iki"])
      service.recordInteraction({
        partyType: "party.contact",
        partyId: ALI,
        channel: "note",
        direction: "out",
        summary,
        occurredAt: "2026-11-01T10:00:00.000Z",
      });
    expect(
      service.timeline({ partyType: "party.contact", partyId: ALI })
    ).toHaveLength(2);
  });
});

describe("satisfaction", () => {
  test("a low score opens one task and tells the program; a good one does not", () => {
    const { service, tasks, events } = setup();
    const low = service.recordSatisfaction({
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      partyType: "party.contact",
      partyId: ALI,
      score: 2,
      note: " geç geldi ",
      channel: "phone",
    });
    expect(low).toMatchObject({
      score: 2,
      note: "geç geldi",
      channel: "phone",
      taskType: "reminder.task",
      taskId: tasks.opened[0]?.id,
      version: 2,
    });
    expect(tasks.opened[0]).toMatchObject({
      targetType: "workorder.work_order",
      targetId: WORK_ORDER,
      partyId: ALI,
      title: "Düşük memnuniyet: 2/5",
      note: "geç geldi",
      score: 2,
    });
    expect(events).toContainEqual({
      type: "low-score",
      satisfaction: low,
      task: tasks.opened[0] && {
        type: "reminder.task",
        id: tasks.opened[0].id,
      },
    });
    const again = service.updateSatisfaction(low.id, low.version, {
      score: 1,
      note: null,
      channel: null,
    });
    expect(again).toMatchObject({ score: 1, note: null, channel: null });
    expect(tasks.opened).toHaveLength(1);
    const good = service.recordSatisfaction({
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER_2,
      score: 5,
      recordedAt: "2026-11-01T10:00:00.000Z",
    });
    expect(good).toMatchObject({
      taskId: null,
      partyType: null,
      recordedAt: "2026-11-01T10:00:00.000Z",
    });
    const lowered = service.updateSatisfaction(good.id, good.version, {
      score: 3,
    });
    expect(lowered.taskId).toBe(tasks.opened[1]?.id);
    expect(
      service.updateSatisfaction(lowered.id, lowered.version, {}).version
    ).toBe(lowered.version);
    expect(
      service.satisfactionFor("workorder.work_order", WORK_ORDER)?.id
    ).toBe(low.id);
    expect(service.satisfactionFor("workorder.work_order", ALI)).toBeNull();
  });

  test("a record is scored once; without a tasks port a low score only tells the program", () => {
    const { service, events } = setup({ tasks: undefined, lowScore: 4 });
    const input = {
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      score: 4,
    };
    const score = service.recordSatisfaction(input);
    expect(score.taskId).toBeNull();
    expect(events).toContainEqual({
      type: "low-score",
      satisfaction: score,
      task: null,
    });
    expect(refusal(() => service.recordSatisfaction(input)).code).toBe(
      "alreadyRated"
    );
    expect(
      refusal(() =>
        service.recordSatisfaction({
          ...input,
          subjectId: WORK_ORDER_2,
          score: 6,
        })
      ).fields
    ).toEqual({
      score: "1 ile 5 arasında bir puan girin.",
    });
    expect(
      refusal(() =>
        service.updateSatisfaction(score.id, score.version, { score: 0 })
      ).fields
    ).toEqual({
      score: "1 ile 5 arasında bir puan girin.",
    });
    expect(
      refusal(() => service.updateSatisfaction("n" as SatisfactionId, 1, {}))
        .code
    ).toBe("satisfactionNotFound");
  });

  test("counts scores by record type and the company's days", () => {
    const { service } = setup();
    const scores: [string, number, string][] = [
      [WORK_ORDER, 5, "2026-11-09T21:30:00.000Z"], // 10 November 00:30 in Istanbul
      [WORK_ORDER_2, 2, "2026-11-10T20:59:59.000Z"], // 10 November 23:59
      ["0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c73", 4, "2026-11-10T21:00:00.000Z"], // 11 November
    ];
    for (const [subjectId, score, recordedAt] of scores)
      service.recordSatisfaction({
        subjectType: "workorder.work_order",
        subjectId,
        score,
        recordedAt,
      });
    service.recordSatisfaction({
      subjectType: "konaklama.stay",
      subjectId: WORK_ORDER,
      score: 1,
    });
    expect(service.satisfactionSummary()).toEqual({
      count: 4,
      averageHundredths: 300,
      distribution: [1, 1, 0, 1, 1],
      low: 2,
    });
    expect(
      service.satisfactionSummary({
        subjectType: "workorder.work_order",
        from: "2026-11-10",
        to: "2026-11-10",
      })
    ).toEqual({
      count: 2,
      averageHundredths: 350,
      distribution: [0, 1, 0, 0, 1],
      low: 1,
    });
    expect(service.satisfactionSummary({ from: "2026-12-01" })).toEqual({
      count: 0,
      averageHundredths: null,
      distribution: [0, 0, 0, 0, 0],
      low: 0,
    });
  });
});

describe("request extraction", () => {
  test("saves rules and reads a text with them and the built-in ones", () => {
    const { service } = setup();
    const device = service.saveExtractRule({
      name: " Cihaz ",
      field: "cihaz",
      kind: "keyword",
      keywords: [" kombi ", "şofben"],
      value: "Kombi",
      priority: 10,
    });
    expect(device).toMatchObject({
      name: "Cihaz",
      keywords: ["kombi", "şofben"],
      pattern: null,
      isActive: true,
    });
    const order = service.saveExtractRule({
      name: "Sipariş",
      field: "siparis",
      kind: "pattern",
      pattern: "sipariş no:? *(\\d+)",
    });
    expect(order.keywords).toEqual([]);
    const off = service.saveExtractRule({
      name: "Kapalı",
      field: "ariza",
      kind: "keyword",
      keywords: ["su"],
      isActive: false,
    });
    const result = service.extract(
      "Merhaba, KOMBİ su akıtıyor. Sipariş no 4711, tel 0532 123 45 67, yarın gelebilir misiniz?"
    );
    expect(result.fields).toMatchObject({
      cihaz: { value: "Kombi", raw: "KOMBİ", ruleId: device.id },
      siparis: { value: "4711", ruleId: order.id },
      phone: { value: "+905321234567", ruleId: null },
      date: { value: "2026-11-13" },
    });
    expect(result.fields.ariza).toBeUndefined();
    expect(service.listExtractRules().map((r) => r.id)).toEqual([
      device.id,
      off.id,
      order.id,
    ]);
    expect(service.listExtractRules({ active: false })).toEqual([off]);
    const changed = service.saveExtractRule({
      id: off.id,
      version: off.version,
      name: "Açık",
      field: "ariza",
      kind: "keyword",
      keywords: ["su akıtıyor"],
      value: "Su kaçağı",
    });
    expect(service.extract("su akıtıyor").fields.ariza?.value).toBe(
      "Su kaçağı"
    );
    service.removeExtractRule(changed.id, changed.version);
    expect(service.extract("su akıtıyor").fields.ariza).toBeUndefined();
    expect(
      refusal(() => service.removeExtractRule("r" as ExtractRuleId, 1)).code
    ).toBe("extractRuleNotFound");
    expect(
      refusal(() =>
        service.saveExtractRule({
          name: "Bozuk",
          field: "x",
          kind: "pattern",
          pattern: "(",
        })
      ).fields
    ).toEqual({ pattern: "Kalıp okunamadı." });
  });
});
