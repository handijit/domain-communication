import { describe, expect, test } from "vitest";

import {
  CAMPAIGN_ORDERS,
  COMMUNICATION_TEXTS,
  planCampaign,
  resolveRecipient,
  TIME_SENSITIVE_HOURS,
  validateCampaignInput,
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
// (üye G16), a trigger's stage (servis E14), a campaign's order and its address days (E14).

const T = COMMUNICATION_TEXTS;
const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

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
  kind: "informational",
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

describe("a campaign's order", () => {
  const draft = {
    name: "Sezon",
    templateCode: "sezon",
    audienceId: ID,
    dailyCap: 10,
  };

  test("the orders are name and region; the address day is a boolean", () => {
    expect(CAMPAIGN_ORDERS).toEqual(["name", "region"]);
    for (const orderBy of CAMPAIGN_ORDERS)
      expect(
        set(
          validateCampaignInput(
            { ...draft, orderBy, sameAddressSameDay: true },
            T
          )
        )
      ).toEqual({});
    expect(
      set(
        validateCampaignInput(
          {
            ...draft,
            orderBy: "city" as "name",
            sameAddressSameDay: "yes" as unknown as boolean,
          },
          T
        )
      )
    ).toEqual({
      orderBy: T.validation.invalidChoice,
      sameAddressSameDay: T.validation.invalidChoice,
    });
  });

  test("a recipient keeps a region and a folded address key only when given", () => {
    const plain = resolveRecipient(
      { name: "Ali", phone: "+905320000001" },
      null
    );
    expect(plain).not.toHaveProperty("region");
    expect(plain).not.toHaveProperty("addressKey");
    expect(
      resolveRecipient(
        {
          name: "Ali",
          region: " Kadıköy ",
          addressKey: "  Şükrü   SARAÇOĞLU Cad.\tNo:5 ",
        },
        null
      )
    ).toMatchObject({
      region: "Kadıköy",
      addressKey: "sukru saracoglu cad. no:5",
    });
    expect(
      resolveRecipient({ name: "Ali", region: " ", addressKey: "" }, null)
    ).not.toHaveProperty("addressKey");
  });
});

describe("planCampaign with the runs of one address", () => {
  const plan = (groups: number[], sentToday = 0, dailyCap = 5) =>
    planCampaign({
      pending: groups.reduce((sum, size) => sum + size, 0),
      dailyCap,
      from: "2026-11-12",
      sentToday,
      businessDaysOnly: false,
      groups,
    });

  test("a run that does not fit in what is left of a day waits for the next day", () => {
    // 2 + 2 fit in 5; the next run of 3 does not fit in the 1 left.
    expect(plan([2, 2, 3, 1])).toEqual([
      { date: "2026-11-12", count: 4 },
      { date: "2026-11-13", count: 4 },
    ]);
    // A run exactly the size of what is left fills the day.
    expect(plan([3, 2, 5])).toEqual([
      { date: "2026-11-12", count: 5 },
      { date: "2026-11-13", count: 5 },
    ]);
  });

  test("today's sends are taken off, and a day that takes nothing is not listed", () => {
    expect(plan([3, 1], 3)).toEqual([{ date: "2026-11-13", count: 4 }]);
    expect(plan([1, 3], 3)).toEqual([
      { date: "2026-11-12", count: 1 },
      { date: "2026-11-13", count: 3 },
    ]);
  });

  test("a run larger than a day's capacity goes on as it fits", () => {
    // 6 at an address with a capacity of 5: 1 after the first run, 5 the next day.
    expect(plan([4, 6])).toEqual([
      { date: "2026-11-12", count: 5 },
      { date: "2026-11-13", count: 5 },
    ]);
    expect(plan([12], 0, 5)).toEqual([
      { date: "2026-11-12", count: 5 },
      { date: "2026-11-13", count: 5 },
      { date: "2026-11-14", count: 2 },
    ]);
    // Runs of one are what the plan without groups gives.
    expect(plan([1, 1, 1, 1, 1, 1, 1])).toEqual(
      planCampaign({
        pending: 7,
        dailyCap: 5,
        from: "2026-11-12",
        sentToday: 0,
        businessDaysOnly: false,
      })
    );
  });

  test("business days only skips the weekend with the runs too", () => {
    expect(
      planCampaign({
        pending: 8,
        dailyCap: 4,
        from: "2026-11-13",
        sentToday: 0,
        businessDaysOnly: true,
        groups: [3, 3, 2],
      })
    ).toEqual([
      { date: "2026-11-13", count: 3 },
      { date: "2026-11-16", count: 3 },
      { date: "2026-11-17", count: 2 },
    ]);
  });

  test("nothing waiting is no day; a time-sensitive message is worth 24 hours", () => {
    expect(plan([])).toEqual([]);
    expect(TIME_SENSITIVE_HOURS).toBe(24);
  });
});
