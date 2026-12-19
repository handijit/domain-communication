import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { TemplateSubject } from "../../lib/index";
import {
  createCommunicationService,
  migrateCommunicationSchema,
} from "../../lib/sqlite";
import { EVENTS, setup } from "../support/communication";

// The engines' wave 1 requests through the service: a trigger's stage (servis E14) and a
// template's subject and its variables (üye G16).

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

describe("a trigger's stage", () => {
  const events = {
    ...EVENTS,
    "workorder.work_order.transitioned": {
      label: "İş emri geçişi",
      subjectType: "workorder.work_order",
      statuses: ["open", "complete"],
      stages: ["diagnosis", "repair"],
    },
  } as const;

  test("a trigger of a stage matches only when the event carries that stage", () => {
    const { service, template } = setup({ events });
    template({ code: "teshis", body: "Cihazınız teşhiste." });
    template({ code: "durum", body: "İşinizin durumu değişti." });
    const staged = service.saveTrigger({
      name: "Teşhis aşaması",
      event: "workorder.work_order.transitioned",
      status: "open",
      stage: " diagnosis ",
      templateCode: "teshis",
      channels: ["sms"],
    });
    expect(staged.stage).toBe("diagnosis");
    expect(service.getTrigger(staged.id)).toMatchObject({
      status: "open",
      stage: "diagnosis",
    });
    const any = service.saveTrigger({
      name: "Her geçiş",
      event: "workorder.work_order.transitioned",
      templateCode: "durum",
      channels: ["sms"],
    });
    expect(any.stage).toBeNull();
    const match = (status: string, stage?: string | null) =>
      service
        .matchTriggers({
          event: "workorder.work_order.transitioned",
          status,
          ...(stage === undefined ? {} : { stage }),
        })
        .matched.map((trigger) => trigger.id);
    expect(match("open", "diagnosis")).toEqual([any.id, staged.id]);
    expect(match("open", "repair")).toEqual([any.id]);
    expect(match("open")).toEqual([any.id]);
    expect(match("complete", "diagnosis")).toEqual([any.id]);
    // The stage and the status together are what the trigger waits for.
    expect(match("open", null)).toEqual([any.id]);
  });

  test("a stage the event does not declare is refused", () => {
    const { service, template } = setup({ events });
    template({ code: "teshis", body: "Teşhis" });
    expect(
      refusal(() =>
        service.saveTrigger({
          name: "Boya",
          event: "workorder.work_order.transitioned",
          stage: "paint",
          templateCode: "teshis",
          channels: ["sms"],
        })
      ).fields
    ).toEqual({ stage: "Bu olay “paint” aşamasını bilmiyor." });
  });
});

describe("a template's subject", () => {
  const subjects: Readonly<Record<string, TemplateSubject>> = {
    "shift.definition": {
      label: "Vardiya daveti",
      variables: {
        "vardiya.baslangic": { label: "Başlangıç", sample: "09:00" },
        "vardiya.rol": { label: "Görev", sample: "Kayıt masası" },
        "etkinlik.ad": { label: "Etkinlik" },
      },
    },
    "membership.match": {
      label: "Maç daveti",
      variables: {
        "mac.rakip": { label: "Rakip", sample: "Yıldızspor" },
        "mac.saat": { label: "Saat", sample: "14:00" },
        "mac.toplanma": { label: "Toplanma yeri", sample: "Kulüp binası" },
      },
    },
    "membership.meeting": {
      label: "Genel kurul çağrısı",
      variables: {
        "toplanti.tarih": { label: "Tarih", sample: "2026-12-05" },
        gundem: { label: "Gündem", sample: [{ madde: "Açılış" }] },
      },
    },
  };

  test("the editor lists the subjects in label order with their variables", () => {
    const { service } = setup({ subjects });
    expect(service.templateSubjects()).toEqual([
      {
        subjectType: "membership.meeting",
        label: "Genel kurul çağrısı",
        variables: [
          { name: "toplanti.tarih", label: "Tarih", sample: "2026-12-05" },
          { name: "gundem", label: "Gündem", sample: [{ madde: "Açılış" }] },
        ],
      },
      {
        subjectType: "membership.match",
        label: "Maç daveti",
        variables: [
          { name: "mac.rakip", label: "Rakip", sample: "Yıldızspor" },
          { name: "mac.saat", label: "Saat", sample: "14:00" },
          {
            name: "mac.toplanma",
            label: "Toplanma yeri",
            sample: "Kulüp binası",
          },
        ],
      },
      {
        subjectType: "shift.definition",
        label: "Vardiya daveti",
        variables: [
          { name: "vardiya.baslangic", label: "Başlangıç", sample: "09:00" },
          { name: "vardiya.rol", label: "Görev", sample: "Kayıt masası" },
          { name: "etkinlik.ad", label: "Etkinlik", sample: null },
        ],
      },
    ]);
    expect(setup().service.templateSubjects()).toEqual([]);
  });

  test("a subject's template reads its variables, is listed by subject and previews with samples", () => {
    const { service, template } = setup({ subjects });
    const match = template({
      code: "mac_daveti",
      name: "Maç daveti",
      subjectType: "membership.match",
      body: "{{recipient.name}}: {{mac.rakip}} maçı {{mac.saat}}, toplanma {{mac.toplanma}}.",
    });
    expect(match).toMatchObject({
      subjectType: "membership.match",
      fields: ["recipient.name", "mac.rakip", "mac.saat", "mac.toplanma"],
    });
    const shift = template({
      code: "vardiya_daveti",
      name: "Vardiya daveti",
      subjectType: "shift.definition",
      body: "{{etkinlik.ad}} {{vardiya.baslangic}} {{vardiya.rol}}",
    });
    const plain = template();
    expect(plain.subjectType).toBeNull();
    expect(
      service
        .listTemplates({ subjectType: "membership.match" })
        .rows.map((row) => row.id)
    ).toEqual([match.id]);
    expect(
      service
        .listTemplates({ subjectType: "shift.definition" })
        .rows.map((row) => row.id)
    ).toEqual([shift.id]);
    expect(service.listTemplates().total).toBe(3);

    // The samples fill the preview; the data given goes over them.
    expect(service.previewTemplate(match.id).text).toBe(
      ": Yıldızspor maçı 14:00, toplanma Kulüp binası."
    );
    expect(
      service.previewTemplate(
        match.id,
        { mac: { rakip: "Güneşspor", saat: "16:30", toplanma: "Stat" } },
        { name: "Ece" }
      ).text
    ).toBe("Ece: Güneşspor maçı 16:30, toplanma Stat.");
    // A variable without a sample stays missing in the preview.
    expect(service.previewTemplate(shift.id).missing).toEqual(["etkinlik.ad"]);
    // A template without a subject previews with the data given only.
    expect(service.previewTemplate(plain.id).missing).toEqual(["job.no"]);
  });

  test("a variable the subject does not declare, or an unknown subject, is refused", () => {
    const { service, template } = setup({ subjects });
    expect(
      refusal(() =>
        template({
          code: "mac_daveti",
          subjectType: "membership.match",
          body: "{{mac.rakip}} {{vardiya.rol}}",
        })
      ).fields
    ).toEqual({
      body: "Bu konunun şablonunda olmayan değişkenler: vardiya.rol.",
    });
    expect(
      refusal(() =>
        template({ code: "x", subjectType: "membership.trip", body: "Yol" })
      ).fields
    ).toEqual({
      subjectType: "“membership.trip” konu türü bu programda tanımlı değil.",
    });
    // A change keeps the check: the saved subject's template cannot gain a foreign variable.
    const saved = template({
      code: "kurul",
      subjectType: "membership.meeting",
      body: "{{toplanti.tarih}} {{#each gundem as g}}{{g.madde}} {{/each}}",
    });
    expect(
      refusal(() =>
        service.saveTemplate({
          id: saved.id,
          version: saved.version,
          code: saved.code,
          channel: saved.channel,
          name: saved.name,
          subjectType: saved.subjectType,
          body: "{{toplanti.yer}}",
        })
      ).fields
    ).toEqual({
      body: "Bu konunun şablonunda olmayan değişkenler: toplanti.yer.",
    });
  });

  test("a subject or a variable the program declares wrongly is a programmer's mistake", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateCommunicationSchema(db);
    const make = (given: Readonly<Record<string, TemplateSubject>>) => () =>
      createCommunicationService({ db } as never, { subjects: given });
    expect(make({ Mac: { label: "M", variables: {} } })).toThrow(TypeError);
    expect(
      make({
        "a.b": { label: "M", variables: { "recipient.name": { label: "A" } } },
      })
    ).toThrow(/recipient/);
    expect(
      make({
        "a.b": { label: "M", variables: { "mac..saat": { label: "S" } } },
      })
    ).toThrow(TypeError);
    expect(make(subjects)).not.toThrow();
  });
});
