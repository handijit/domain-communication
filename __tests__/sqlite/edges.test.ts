import { createFormat } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  extractRequest,
  isCommunicationError,
  validateExtractRuleInput,
  COMMUNICATION_TEXTS,
} from "../../lib/index";
import type { ExtractRuleSpec } from "../../lib/index";
import { setup, WORK_ORDER } from "../support/communication";

const reasonOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return String(error.details.reason);
  }
  throw new Error("expected a refusal");
};

const rule = (pattern: string): ExtractRuleSpec => ({
  id: null,
  field: "no",
  kind: "pattern",
  pattern,
  keywords: [],
  value: null,
  priority: 1,
});

describe("patterns and long texts", () => {
  test("a repeated group that varies, or too many tries, is refused when saved", () => {
    const check = (pattern: string) =>
      validateExtractRuleInput(
        { name: "x", field: "no", kind: "pattern", pattern },
        COMMUNICATION_TEXTS
      ).pattern;
    expect(check("(a+){2,3}")).toBe(
      COMMUNICATION_TEXTS.validation.riskyPattern
    );
    expect(check("(a|b){2}")).toBe(COMMUNICATION_TEXTS.validation.riskyPattern);
    expect(check("a*b*c*d")).toBe(COMMUNICATION_TEXTS.validation.riskyPattern);
    expect(check("no:? *(\\d+)")).toBeUndefined();
    expect(check("a{2,5}(?:b)?")).toBeUndefined();
  });

  test("a long line is read in pieces cut after a space, or at the limit without one", () => {
    const spaced = `${"söz ".repeat(80)}no: 4521`;
    expect(extractRequest(spaced, [rule("no: (\\d+)")]).fields.no?.value).toBe(
      "4521"
    );
    const solid = `${"x".repeat(450)}AB12`;
    const found = extractRequest(solid, [rule("AB(\\d+)")]).fields.no;
    expect(found).toMatchObject({ value: "12", start: 450 });
  });
});

describe("rendering", () => {
  test("a template is written with the company's formats", () => {
    const { service, template } = setup({ format: createFormat() });
    const debt = template({
      code: "debt",
      body: "Borcunuz {{amount | money}}.",
    });
    expect(service.previewTemplate(debt.id, { amount: 100 }).text).toContain(
      "Borcunuz"
    );
  });
});

describe("the service's smaller paths", () => {
  test("a contact recipient is filled from the card for whatever it was not given", () => {
    const { service, template, contact } = setup();
    const saved = template({
      code: "k",
      body: "{{recipient.name}} {{recipient.email}} {{recipient.phone}}",
    });
    const ali = contact({
      name: "Ali",
      phone: "05321234567",
      email: "ali@ornek.com",
    });
    expect(
      service.previewTemplate(
        saved.id,
        {},
        {
          partyType: "party.contact",
          partyId: ali.id,
          phone: "05329999999",
          email: "a@b.co",
        }
      ).text
    ).toBe("Ali a@b.co +905329999999");
    expect(
      service.previewTemplate(
        saved.id,
        {},
        {
          partyType: "party.contact",
          partyId: ali.id,
          name: "Bey",
          phone: "05329999999",
        }
      ).text
    ).toBe("Bey ali@ornek.com +905329999999");
    expect(
      service.previewTemplate(
        saved.id,
        {},
        {
          partyType: "party.contact",
          partyId: ali.id,
          name: "Bey",
          phone: "05329999999",
          email: "a@b.co",
        }
      ).text
    ).toBe("Bey a@b.co +905329999999");
  });

  test("a contact recipient needs the contacts port", () => {
    const { service, template } = setup({ withoutContacts: true });
    const saved = template();
    expect(
      reasonOf(() =>
        service.previewTemplate(
          saved.id,
          {},
          { partyType: "party.contact", partyId: WORK_ORDER }
        )
      )
    ).toBe("noContacts");
  });

  test("every interaction, the corrections too, without a filter", () => {
    const { service } = setup();
    const visit = service.recordInteraction({
      partyType: "party.contact",
      partyId: WORK_ORDER,
      channel: "visit",
      direction: "out",
      summary: "Keşif",
    });
    service.voidInteraction(visit.id, "yanlış kişi");
    expect(service.listInteractions({ includeVoided: true }).total).toBe(2);
  });

  test("conditions: an event without variables, values not given, a status the event did not carry", () => {
    const { service } = setup();
    const appointment = service.saveTrigger({
      name: "Randevu",
      event: "scheduling.appointment.created",
      condition: "1 = 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    expect(
      service.matchTriggers({ event: "scheduling.appointment.created" }).matched
    ).toEqual([appointment]);
    service.saveTrigger({
      name: "Koşullu",
      event: "workorder.work_order.transitioned",
      status: "ready",
      condition: "amount > 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    const noStatus = service.matchTriggers({
      event: "workorder.work_order.transitioned",
    });
    expect(noStatus.matched).toEqual([]);
    const noValues = service.matchTriggers({
      event: "workorder.work_order.transitioned",
      status: "ready",
    });
    // `amount` was not given: it reads as `boş`, and `boş > 1` is no match.
    expect(noValues.problems).toEqual([]);
    expect(noValues.matched).toEqual([]);
  });
});

describe("the last corners", () => {
  test("backreferences, property classes and bracket classes in a pattern; a stored risky one finds nothing", () => {
    const check = (pattern: string) =>
      validateExtractRuleInput(
        { name: "x", field: "no", kind: "pattern", pattern },
        COMMUNICATION_TEXTS
      ).pattern;
    expect(check("(a)\\1")).toBe(COMMUNICATION_TEXTS.validation.riskyPattern);
    expect(check("\\p{L}{2}\\u{1F600}[a\\]b]x")).toBeUndefined();
    expect(extractRequest("aaaa", [rule("(a+)+")]).fields).toEqual({});
  });

  test("a condition that the values make impossible is the trigger's problem", () => {
    const { service } = setup();
    const trigger = service.saveTrigger({
      name: "Bölme",
      event: "workorder.work_order.transitioned",
      condition: "1 / amount > 0",
      templateCode: "ready",
      channels: ["sms"],
    });
    expect(
      service.matchTriggers({
        event: "workorder.work_order.transitioned",
        values: { amount: 0 },
      }).problems
    ).toEqual([{ triggerId: trigger.id, message: expect.any(String) }]);
  });
});
