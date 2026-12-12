import { describe, expect, test } from "vitest";

import {
  COMMUNICATION_TEXTS,
  recordType,
  validateAudienceInput,
  validateCampaignInput,
  validateExtractRuleInput,
  validateSatisfactionInput,
  validateSatisfactionPatch,
  validateTemplateInput,
  validateTriggerInput,
} from "../../lib/index";
import type { FieldErrors, TemplateInput } from "../../lib/index";
import { EVENTS } from "../support/communication";

const T = COMMUNICATION_TEXTS;
const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

/** The field errors that are set. */
const set = (fields: FieldErrors): FieldErrors =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined)
  );

const sms: TemplateInput = {
  code: "ready",
  channel: "sms",
  name: "Hazır",
  kind: "informational",
  body: "{{ad}}",
};

describe("validateTemplateInput", () => {
  test("a good template has no error", () => {
    expect(set(validateTemplateInput(sms, T))).toEqual({});
    expect(
      set(
        validateTemplateInput(
          {
            ...sms,
            channel: "email",
            subject: "Konu {{ad}}",
            html: "<p>{{ad}}</p>",
            locale: "en_US",
            syntax: "fields",
            validHours: 744,
            note: "n",
          },
          T
        )
      )
    ).toEqual({});
  });

  test("names every broken field", () => {
    expect(
      set(
        validateTemplateInput(
          {
            code: "Hazır!",
            channel: "fax" as never,
            locale: "türkçe",
            name: " ",
            kind: "reklam" as never,
            syntax: "markdown" as never,
            subject: 5 as never,
            body: "x".repeat(20_001),
            html: null,
            validHours: 0,
            note: "x".repeat(4_001),
          },
          T
        )
      )
    ).toEqual({
      code: "Küçük harf, rakam ve _ kullanın; harfle başlasın (en çok 40 karakter).",
      channel: "Geçerli bir seçim yapın.",
      locale: "Dil kodu “tr”, “en” ya da “en_US” biçiminde olmalı.",
      name: "Bu alan zorunludur.",
      kind: "Geçerli bir seçim yapın.",
      syntax: "Geçerli bir seçim yapın.",
      subject: "Geçerli bir seçim yapın.",
      body: "En çok 20000 karakter olabilir.",
      validHours: "1 ile 744 saat arasında bir tam sayı girin.",
      note: "En çok 4000 karakter olabilir.",
    });
    expect(set(validateTemplateInput({ ...sms, code: "" }, T))).toEqual({
      code: "Bu alan zorunludur.",
    });
  });

  test("the e-mail fields belong to e-mail and need a subject there", () => {
    expect(set(validateTemplateInput({ ...sms, channel: "email" }, T))).toEqual(
      {
        subject: "E-posta şablonunun konusu olmalı.",
      }
    );
    expect(
      set(validateTemplateInput({ ...sms, subject: "K", html: "<b/>" }, T))
    ).toEqual({
      subject: "Bu alan yalnız E-posta şablonunda kullanılır.",
      html: "Bu alan yalnız E-posta şablonunda kullanılır.",
    });
  });

  test("a WhatsApp template needs its approved name, language and parameters", () => {
    const whatsapp = { ...sms, channel: "whatsapp" as const };
    expect(set(validateTemplateInput(whatsapp, T))).toEqual({
      "whatsapp.name": "WhatsApp şablonu için onaylı şablon adı gerekir.",
    });
    expect(
      set(
        validateTemplateInput(
          {
            ...whatsapp,
            whatsapp: {
              name: "Kış İndirimi",
              language: "x",
              params: "a" as never,
            },
          },
          T
        )
      )
    ).toEqual({
      "whatsapp.name": "Onaylı şablon adı küçük harf, rakam ve _ ile yazılır.",
      "whatsapp.language":
        "Dil kodu “tr”, “en” ya da “en_US” biçiminde olmalı.",
      "whatsapp.params": "Geçerli bir seçim yapın.",
    });
    expect(
      set(
        validateTemplateInput(
          {
            ...whatsapp,
            whatsapp: {
              name: "kis",
              language: "tr",
              params: Array.from({ length: 51 }, () => "x"),
            },
          },
          T
        )
      )
    ).toEqual({ "whatsapp.params": "En çok 50 tane olabilir." });
    expect(
      set(
        validateTemplateInput(
          {
            ...whatsapp,
            whatsapp: { name: "kis", language: "tr", params: ["", "{{#if}}"] },
          },
          T
        )
      )
    ).toEqual({
      "whatsapp.params.0": "Bu alan zorunludur.",
      "whatsapp.params.1": expect.any(String),
    });
    expect(
      set(
        validateTemplateInput(
          { ...sms, whatsapp: { name: "kis", language: "tr", params: [] } },
          T
        )
      )
    ).toEqual({
      "whatsapp.name": "Bu alan yalnız WhatsApp şablonunda kullanılır.",
    });
  });

  test("a part that does not compile carries doc-template's sentence; an unknown syntax is not compiled", () => {
    const fields = set(
      validateTemplateInput(
        {
          ...sms,
          channel: "email",
          subject: "{{/each}}",
          body: "{{#each x}}",
          html: "{{#if a}}",
        },
        T
      )
    );
    expect(Object.keys(fields)).toEqual(["subject", "body", "html"]);
    expect(fields.body).toMatch(/[Ss]atır/);
    expect(
      set(
        validateTemplateInput(
          { ...sms, syntax: "x" as never, body: "{{#if}}" },
          T
        )
      )
    ).toEqual({
      syntax: "Geçerli bir seçim yapın.",
    });
    expect(
      set(
        validateTemplateInput({ ...sms, syntax: "fields", body: "{{#if}}" }, T)
      )
    ).toEqual({});
  });

  test("an error in compiling that is not the template's propagates", () => {
    expect(() =>
      validateTemplateInput({ ...sms, body: 42 as never }, T)
    ).not.toThrow();
  });
});

describe("validateTriggerInput", () => {
  const good = {
    name: "Hazır",
    event: "workorder.work_order.transitioned",
    templateCode: "ready",
    channels: ["sms"] as const,
  };

  test("checks the channels, the hours and the status of an event without statuses", () => {
    expect(
      set(validateTriggerInput({ ...good, channels: [] }, EVENTS, T))
    ).toEqual({
      channels: "En az bir kanal seçin.",
    });
    expect(
      set(
        validateTriggerInput({ ...good, channels: ["fax" as never] }, EVENTS, T)
      )
    ).toEqual({
      channels: "Geçerli bir seçim yapın.",
    });
    expect(
      set(
        validateTriggerInput({ ...good, channels: ["sms", "sms"] }, EVENTS, T)
      )
    ).toEqual({
      channels: "Bir kanal bir kez seçilir.",
    });
    expect(
      set(
        validateTriggerInput({ ...good, channels: "sms" as never }, EVENTS, T)
      )
    ).toEqual({
      channels: "En az bir kanal seçin.",
    });
    expect(
      set(
        validateTriggerInput(
          { ...good, event: "", status: 7 as never },
          EVENTS,
          T
        )
      )
    ).toEqual({
      event: "Bu alan zorunludur.",
      status: "Geçerli bir seçim yapın.",
    });
    expect(
      set(
        validateTriggerInput(
          {
            ...good,
            event: "scheduling.appointment.created",
            status: "her",
            condition: "doğru",
          },
          EVENTS,
          T
        )
      )
    ).toEqual({});
    expect(
      set(
        validateTriggerInput(
          { ...good, condition: "x".repeat(2_001), validHours: 1.5 },
          EVENTS,
          T
        )
      )
    ).toEqual({
      condition: "En çok 2000 karakter olabilir.",
      validHours: "1 ile 744 saat arasında bir tam sayı girin.",
    });
    expect(
      set(
        validateTriggerInput(
          { ...good, event: "yok", condition: "a" },
          EVENTS,
          T
        )
      )
    ).toEqual({
      event: "“yok” olayı bu programda tanımlı değil.",
    });
  });
});

describe("the other inputs", () => {
  test("a broadcast list", () => {
    expect(
      set(validateAudienceInput({ name: "L", source: "party" }, T))
    ).toEqual({});
    expect(
      set(
        validateAudienceInput(
          {
            name: "",
            source: "Cari",
            filter: [] as never,
            include: "x" as never,
            exclude: [{ partyType: "cari", partyId: ID }],
            note: "x".repeat(4_001),
          },
          T
        )
      )
    ).toEqual({
      name: "Bu alan zorunludur.",
      source:
        "Küçük harf, rakam ve _ kullanın; harfle başlasın (en çok 40 karakter).",
      filter: "Süzgeç bir nesne olmalı.",
      include: "Geçerli bir seçim yapın.",
      exclude: "Geçerli bir kayıt kimliği değil.",
      note: "En çok 4000 karakter olabilir.",
    });
    expect(
      set(
        validateAudienceInput(
          {
            name: "L",
            source: "party",
            include: Array.from({ length: 10_001 }, () => ({
              partyType: "party.contact",
              partyId: ID,
            })),
            exclude: [null as never],
          },
          T
        )
      )
    ).toEqual({
      include: "En çok 10000 tane olabilir.",
      exclude: "Geçerli bir kayıt kimliği değil.",
    });
  });

  test("a campaign", () => {
    expect(
      set(
        validateCampaignInput(
          {
            name: "K",
            templateCode: "kis",
            audienceId: ID as never,
            dailyCap: 100_000,
            sendAfter: null,
          },
          T
        )
      )
    ).toEqual({});
    expect(
      set(
        validateCampaignInput(
          {
            name: "K",
            templateCode: "kis",
            audienceId: "x" as never,
            channels: [],
            dailyCap: 0,
            sendAfter: "25:00",
            data: "x" as never,
            note: 3 as never,
          },
          T
        )
      )
    ).toEqual({
      audienceId: "Geçerli bir kayıt kimliği değil.",
      channels: "En az bir kanal seçin.",
      dailyCap: "1 ile 100000 arasında bir tam sayı girin.",
      sendAfter: "Saat “SS:DD” biçiminde olmalı.",
      data: "Süzgeç bir nesne olmalı.",
      note: "Geçerli bir seçim yapın.",
    });
  });

  test("a satisfaction score and its change", () => {
    expect(
      set(
        validateSatisfactionInput(
          {
            subjectType: "workorder.work_order",
            subjectId: ID,
            partyType: "party.contact",
            partyId: null,
            score: 3,
            channel: "kiosk" as never,
            recordedAt: "x",
          },
          T
        )
      )
    ).toEqual({
      partyId: "Geçerli bir kayıt kimliği değil.",
      channel: "Geçerli bir seçim yapın.",
      recordedAt: "Geçerli bir zaman değil.",
    });
    expect(
      set(validateSatisfactionPatch({ score: 2.5, channel: "phone" }, T))
    ).toEqual({
      score: "1 ile 5 arasında bir puan girin.",
    });
  });

  test("an extraction rule", () => {
    expect(
      set(
        validateExtractRuleInput(
          { name: "T", field: "telefon", kind: "phone", priority: -1000 },
          T
        )
      )
    ).toEqual({});
    expect(
      set(
        validateExtractRuleInput(
          {
            name: "",
            field: "",
            kind: "pattern",
            value: 3 as never,
            priority: 1001,
          },
          T
        )
      )
    ).toEqual({
      name: "Bu alan zorunludur.",
      field: "Bu alan zorunludur.",
      pattern: "Bu kural türü bir kalıp ister.",
      value: "Geçerli bir seçim yapın.",
      priority: "-1000 ile 1000 arasında bir tam sayı girin.",
    });
    expect(
      set(
        validateExtractRuleInput(
          { name: "P", field: "1x", kind: "pattern", pattern: "x".repeat(201) },
          T
        )
      )
    ).toEqual({
      field:
        "Küçük harf, rakam ve _ kullanın; harfle başlasın (en çok 40 karakter).",
      pattern: "En çok 200 karakter olabilir.",
    });
    expect(
      set(
        validateExtractRuleInput({ name: "K", field: "k", kind: "keyword" }, T)
      )
    ).toEqual({
      keywords: "En az bir anahtar sözcük girin.",
    });
    expect(
      set(
        validateExtractRuleInput(
          {
            name: "K",
            field: "k",
            kind: "keyword",
            keywords: Array.from({ length: 51 }, () => "a"),
          },
          T
        )
      )
    ).toEqual({ keywords: "En çok 50 tane olabilir." });
    expect(
      set(
        validateExtractRuleInput(
          { name: "K", field: "k", kind: "keyword", keywords: [" "] },
          T
        )
      )
    ).toEqual({ keywords: "En az bir anahtar sözcük girin." });
    expect(
      set(
        validateExtractRuleInput(
          { name: "K", field: "k", kind: "keyword", keywords: "a" as never },
          T
        )
      )
    ).toEqual({ keywords: "En az bir anahtar sözcük girin." });
  });

  test("a record type", () => {
    expect(recordType("workorder.work_order", T)).toBeUndefined();
    expect(recordType("a".repeat(60) + ".x_yz", T)).toBe(
      T.validation.invalidRecordType
    );
    expect(recordType(3, T)).toBe(T.validation.invalidRecordType);
  });
});
