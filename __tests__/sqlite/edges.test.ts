import { createFormat } from "@handijitcom/app-kit";
import { describe, expect, test } from "vitest";

import {
  composeMessage,
  extractRequest,
  isCommunicationError,
  resolveRecipient,
  validateExtractRuleInput,
  COMMUNICATION_TEXTS,
} from "../../lib/index";
import type { ExtractRuleSpec } from "../../lib/index";
import { createFakeSender } from "../../lib/testing";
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

describe("rendering's own mistakes", () => {
  test("a mistake that is not the template's is thrown, not answered", () => {
    expect(() =>
      composeMessage(
        {
          channel: "sms",
          syntax: "full",
          subject: null,
          body: 5 as never,
          html: null,
          whatsapp: null,
        },
        {},
        resolveRecipient({ name: "A" }, null)
      )
    ).toThrow(TypeError);
  });

  test("a template that cannot be written with the data is the recipient's outcome; formats are the company's", () => {
    const { service, template } = setup({ format: createFormat() });
    template({ code: "debt", body: "Borcunuz {{amount | money}}." });
    const [bad] = service.send({
      templateCode: "debt",
      recipients: [{ name: "Ali", phone: "05321234567" }],
      data: { amount: "çok" },
      idempotencyKey: "d",
    });
    expect(bad).toMatchObject({ status: "skipped", reason: "render-error" });
    const [good] = service.send({
      templateCode: "debt",
      recipients: [{ name: "Ali", phone: "05321234567" }],
      data: { amount: 12_345 },
      idempotencyKey: "e",
    });
    expect(good).toMatchObject({ status: "submitted" });
    expect(
      service.previewTemplate(
        service.listTemplates({ code: "debt" }).rows[0]!.id,
        { amount: 100 }
      ).text
    ).toContain("Borcunuz");
  });
});

describe("the service's smaller paths", () => {
  test("a list refuses a bad source before its filter; ties in names keep their ids' order", () => {
    const { service, contact } = setup();
    expect(
      reasonOf(() => service.saveAudience({ name: "x", source: "" }))
    ).toBe("invalidInput");
    service.saveAudience({ name: "Aynı", source: "party" });
    service.saveAudience({ name: "Aynı", source: "party" });
    const lists = service.listAudiences();
    expect(lists.map((list) => list.id)).toEqual(
      [...lists.map((list) => list.id)].sort()
    );
    contact({ name: "Ali", phone: "05321234567" });
    contact({ name: "Ali", phone: "05329999999" });
    expect(service.audienceMembers(lists[0]!.id).total).toBe(2);
  });

  test("only a paused campaign resumes", () => {
    const { service, template, contact } = setup();
    template({ code: "k", body: "Kış" });
    contact({ name: "Ali", phone: "05321234567" });
    const list = service.saveAudience({ name: "Herkes", source: "party" });
    const draft = service.saveCampaign({
      name: "Kış",
      templateCode: "k",
      audienceId: list.id,
      dailyCap: 1,
    });
    expect(
      reasonOf(() => service.resumeCampaign(draft.id, draft.version))
    ).toBe("campaignState");
  });

  test("a contact recipient is filled from the card for whatever it was not given", () => {
    const { service, template, contact } = setup();
    template({ code: "k", body: "{{recipient.name}} {{recipient.email}}" });
    const ali = contact({
      name: "Ali",
      phone: "05321234567",
      email: "ali@ornek.com",
    });
    const [given] = service.send({
      templateCode: "k",
      recipients: [
        {
          partyType: "party.contact",
          partyId: ali.id,
          phone: "05329999999",
          email: "a@b.co",
        },
      ],
      idempotencyKey: "a",
    });
    expect(given).toMatchObject({
      status: "submitted",
      send: { text: "Ali a@b.co", to: "+905329999999" },
    });
    const [named] = service.send({
      templateCode: "k",
      recipients: [
        {
          partyType: "party.contact",
          partyId: ali.id,
          name: "Bey",
          phone: "05329999999",
        },
      ],
      idempotencyKey: "b",
    });
    expect(named).toMatchObject({ send: { text: "Bey ali@ornek.com" } });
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
    const { service, template, contact } = setup();
    template();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    service.saveTrigger({
      name: "Randevu",
      event: "scheduling.appointment.created",
      condition: "1 = 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    const fired = service.fire({
      event: "scheduling.appointment.created",
      subjectType: "scheduling.appointment",
      subjectId: WORK_ORDER,
      eventKey: "r1",
      data: { job: { no: "1" } },
      recipients: [{ partyType: "party.contact", partyId: ali.id }],
    });
    expect(fired.outcomes).toHaveLength(1);
    service.saveTrigger({
      name: "Koşullu",
      event: "workorder.work_order.transitioned",
      status: "ready",
      condition: "amount > 1",
      templateCode: "ready",
      channels: ["sms"],
    });
    const noStatus = service.fire({
      event: "workorder.work_order.transitioned",
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      eventKey: "w1",
      recipients: [{ partyType: "party.contact", partyId: ali.id }],
    });
    expect(noStatus.matched).toEqual([]);
    const noValues = service.fire({
      event: "workorder.work_order.transitioned",
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      status: "ready",
      eventKey: "w2",
      recipients: [{ partyType: "party.contact", partyId: ali.id }],
    });
    // `amount` was not given: it reads as `boş`, and `boş > 1` is no match.
    expect(noValues.problems).toEqual([]);
    expect(noValues.matched).toEqual([]);
  });

  test("the fake sender answers a function's verdict with a promise", async () => {
    const sender = createFakeSender({
      answer: () => ({ status: "sent", providerRef: "x" }),
      async: true,
    });
    await expect(sender.send({} as never)).resolves.toEqual({
      status: "sent",
      providerRef: "x",
    });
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

  test("a recipient's own field without a value is that recipient's gap", () => {
    expect(
      composeMessage(
        {
          channel: "sms",
          syntax: "full",
          subject: null,
          body: "{{recipient.debt}}",
          html: null,
          whatsapp: null,
        },
        {},
        resolveRecipient({ name: "A", phone: "05321234567" }, null)
      )
    ).toEqual({
      ok: false,
      reason: "missing-fields",
      fields: ["recipient.debt"],
    });
  });

  test("a campaign of another installation offers adoption; a nameless gap is '?'; a draft is adopted as a draft", () => {
    const renewal = () => ({
      origin: "restored" as const,
      previousNodeId: "eski",
      previousNodeRetired: true,
      fullImageApplied: true,
    });
    const { service, template, db } = setup({ renewal });
    template({ code: "k", body: "Kış" });
    template({
      code: "k",
      channel: "email",
      subject: "K",
      body: "Kış",
      locale: "en",
    });
    const list = service.saveAudience({
      name: "Elle",
      source: "party",
      filter: { query: "hiçkimse" },
    });
    const draft = service.saveCampaign({
      name: "Kış",
      templateCode: "k",
      audienceId: list.id,
      channels: ["email"],
      dailyCap: 1,
    });
    db.prepare("UPDATE communication_campaign SET owner_node = 'eski'").run();
    let message = "";
    try {
      service.startCampaign(draft.id, draft.version);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(COMMUNICATION_TEXTS.adoptHint.trim());
    const adopted = service.adoptCampaign(draft.id, draft.version);
    expect(adopted.status).toBe("draft");
    const plain = setup();
    plain.template({ code: "k", body: "Kış" });
    const plainList = plain.service.saveAudience({
      name: "L",
      source: "party",
    });
    const plainDraft = plain.service.saveCampaign({
      name: "K",
      templateCode: "k",
      audienceId: plainList.id,
      dailyCap: 1,
    });
    plain.db
      .prepare("UPDATE communication_campaign SET owner_node = 'eski'")
      .run();
    expect(() =>
      plain.service.cancelCampaign(plainDraft.id, plainDraft.version)
    ).toThrow(
      COMMUNICATION_TEXTS.errors.campaignNotOwner.replace("{devral}", "")
    );
    const people = setup({
      audienceSources: {
        own: { label: "Kendi", resolve: () => [{ email: "a@b.co" }] },
      },
    });
    people.template({
      code: "k",
      channel: "email",
      subject: "K",
      body: "Kış",
      locale: "en",
    });
    const ownList = people.service.saveAudience({
      name: "Kendi",
      source: "own",
    });
    const ownDraft = people.service.saveCampaign({
      name: "K",
      templateCode: "k",
      audienceId: ownList.id,
      channels: ["email"],
      dailyCap: 1,
    });
    expect(() =>
      people.service.startCampaign(ownDraft.id, ownDraft.version)
    ).toThrow(/ilki: \?/);
  });

  test("a condition that the values make impossible is the trigger's problem", () => {
    const { service, template } = setup();
    template();
    const trigger = service.saveTrigger({
      name: "Bölme",
      event: "workorder.work_order.transitioned",
      condition: "1 / amount > 0",
      templateCode: "ready",
      channels: ["sms"],
    });
    const fired = service.fire({
      event: "workorder.work_order.transitioned",
      subjectType: "workorder.work_order",
      subjectId: WORK_ORDER,
      eventKey: "z",
      values: { amount: 0 },
      recipients: [{ phone: "05321234567" }],
    });
    expect(fired.problems).toEqual([
      { triggerId: trigger.id, message: expect.any(String) },
    ]);
  });
});
