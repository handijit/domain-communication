import { describe, expect, test } from "vitest";

import {
  COMMUNICATION_TEXTS,
  validateTemplateInput,
  validateTriggerInput,
} from "../../lib/index";
import type {
  EventDefinition,
  FieldErrors,
  TemplateInput,
  TemplateSubject,
} from "../../lib/index";

// The engines' wave 1 requests on the pure entry: a template's subject and its variables
// (üye G16) and a trigger's stage (servis E14).

const T = COMMUNICATION_TEXTS;

const set = (fields: FieldErrors): FieldErrors =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined)
  );

const SUBJECTS: Readonly<Record<string, TemplateSubject>> = {
  "membership.match": {
    label: "Maç daveti",
    variables: {
      "mac.rakip": { label: "Rakip", sample: "Yıldızspor" },
      "mac.saat": { label: "Saat" },
      kadro: { label: "Kadro" },
    },
  },
};

const invite: TemplateInput = {
  code: "mac_daveti",
  channel: "sms",
  name: "Maç daveti",
  subjectType: "membership.match",
  body: "{{recipient.name}}, {{mac.rakip}} maçı {{mac.saat}}.",
};

describe("a template's subject", () => {
  test("a template that reads only its subject's variables and recipient has no error", () => {
    expect(set(validateTemplateInput(invite, T, SUBJECTS))).toEqual({});
    expect(
      set(
        validateTemplateInput(
          {
            ...invite,
            body: "{{#each kadro as k}}{{k.ad}} {{/each}}{{recipient}}",
          },
          T,
          SUBJECTS
        )
      )
    ).toEqual({});
  });

  test("a variable the subject does not declare is shown under the part that reads it", () => {
    expect(
      set(
        validateTemplateInput(
          { ...invite, body: "{{mac.yer}} {{macx}} {{mac.rakip}}" },
          T,
          SUBJECTS
        )
      )
    ).toEqual({
      body: "Bu konunun şablonunda olmayan değişkenler: mac.yer, macx.",
    });
    expect(
      set(
        validateTemplateInput(
          {
            ...invite,
            channel: "email",
            subject: "{{toplanti.tarih}}",
            body: "{{mac.rakip}}",
            html: "<p>{{vardiya.rol}}</p>",
          },
          T,
          SUBJECTS
        )
      )
    ).toEqual({
      subject: "Bu konunun şablonunda olmayan değişkenler: toplanti.tarih.",
      html: "Bu konunun şablonunda olmayan değişkenler: vardiya.rol.",
    });
  });

  test("a subject must be a record type, and one of the program's when they are given", () => {
    expect(
      set(validateTemplateInput({ ...invite, subjectType: "Mac" }, T, SUBJECTS))
    ).toEqual({ subjectType: T.validation.invalidRecordType });
    expect(
      set(
        validateTemplateInput(
          { ...invite, subjectType: "membership.meeting" },
          T,
          SUBJECTS
        )
      )
    ).toEqual({
      subjectType: "“membership.meeting” konu türü bu programda tanımlı değil.",
    });
    // Without the program's subjects only the form is checked; a blank one is none.
    expect(
      set(validateTemplateInput({ ...invite, subjectType: "a.b" }, T))
    ).toEqual({});
    expect(
      set(
        validateTemplateInput(
          { ...invite, subjectType: " ", body: "{{herhangi}}" },
          T,
          SUBJECTS
        )
      )
    ).toEqual({});
  });
});

describe("a trigger's stage", () => {
  const events: Readonly<Record<string, EventDefinition>> = {
    "workorder.work_order.transitioned": {
      label: "İş emri geçişi",
      statuses: ["open", "complete"],
      stages: ["diagnosis", "repair"],
    },
    "planning.assignee_changed": { label: "Atanan değişti" },
  };
  const base = {
    name: "Teşhis",
    event: "workorder.work_order.transitioned",
    templateCode: "teshis",
    channels: ["sms"] as const,
  };

  test("a declared stage, or any stage of an event that declares none, is accepted", () => {
    expect(
      set(validateTriggerInput({ ...base, stage: "diagnosis" }, events, T))
    ).toEqual({});
    expect(
      set(
        validateTriggerInput(
          { ...base, event: "planning.assignee_changed", stage: "any" },
          events,
          T
        )
      )
    ).toEqual({});
    expect(
      set(validateTriggerInput({ ...base, stage: null }, events, T))
    ).toEqual({});
  });

  test("an undeclared or too long stage is refused", () => {
    expect(
      set(validateTriggerInput({ ...base, stage: "paint" }, events, T))
    ).toEqual({ stage: "Bu olay “paint” aşamasını bilmiyor." });
    expect(
      set(validateTriggerInput({ ...base, stage: "s".repeat(65) }, events, T))
    ).toEqual({ stage: T.validation.invalidChoice });
    expect(
      set(
        validateTriggerInput(
          { ...base, stage: 5 as unknown as string },
          events,
          T
        )
      )
    ).toEqual({ stage: T.validation.invalidChoice });
  });
});
