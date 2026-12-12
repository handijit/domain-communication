import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { TemplateId } from "../../lib/index";
import { setup } from "../support/communication";

const refusal = (
  fn: () => unknown
): { code: string; fields: Record<string, string> } => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return {
      code: String(error.details.reason ?? error.code),
      fields: Object.fromEntries(
        error.fields.map(({ field, message }) => [field, message])
      ),
    };
  }
  throw new Error("expected a refusal");
};

describe("templates", () => {
  test("saves, reads, lists and finds a template's fields", () => {
    const { service, template } = setup();
    const saved = template({ note: "  ilk  ", html: null });
    expect(saved).toMatchObject({
      code: "ready",
      channel: "sms",
      locale: "tr",
      syntax: "full",
      kind: "informational",
      isActive: true,
      note: "ilk",
      subject: null,
      whatsapp: null,
      validHours: null,
      version: 1,
      fields: ["recipient.name", "job.no"],
    });
    expect(service.getTemplate(saved.id)).toEqual(saved);
    expect(service.listTemplates()).toEqual({ rows: [saved], total: 1 });
  });

  test("changes a template under its version and refuses a stale one", () => {
    const { service, template } = setup();
    const saved = template();
    const changed = service.saveTemplate({
      id: saved.id,
      version: saved.version,
      code: "ready",
      channel: "sms",
      name: "Hazır",
      kind: "informational",
      body: "Hazır: {{job.no}}",
      isActive: false,
      validHours: 24,
    });
    expect(changed).toMatchObject({
      version: 2,
      isActive: false,
      validHours: 24,
    });
    expect(() =>
      service.saveTemplate({
        id: saved.id,
        version: 1,
        code: "ready",
        channel: "sms",
        name: "Eski",
        kind: "informational",
        body: "x",
      })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
  });

  test("one template per code, channel and language among live ones", () => {
    const { service, template } = setup();
    const first = template();
    template({ locale: "en", body: "Dear {{recipient.name}}, ready." });
    template({ channel: "email", subject: "Hazır", html: "<p>{{job.no}}</p>" });
    expect(refusal(() => template())).toMatchObject({
      code: "duplicateTemplate",
    });
    const other = template({ code: "baska" });
    expect(
      refusal(() =>
        service.saveTemplate({
          id: other.id,
          version: other.version,
          code: "ready",
          channel: "sms",
          name: "x",
          kind: "informational",
          body: "x",
        })
      ).code
    ).toBe("duplicateTemplate");
    service.removeTemplate(first.id, first.version);
    expect(template().version).toBe(1);
  });

  test("lists by words, code, channel, kind and state, a page at a time", () => {
    const { service, template } = setup();
    template({ name: "Şişe teslim" });
    template({ code: "kampanya", kind: "commercial", name: "Kış indirimi" });
    template({
      code: "kampanya",
      channel: "whatsapp",
      kind: "commercial",
      name: "Kış indirimi WA",
      whatsapp: {
        name: "kis_indirimi",
        language: "tr",
        params: ["{{recipient.name}}"],
      },
      isActive: false,
    });
    expect(service.listTemplates({ query: "sise" }).total).toBe(1);
    expect(service.listTemplates({ code: "kampanya" }).total).toBe(2);
    expect(service.listTemplates({ channel: "whatsapp" }).total).toBe(1);
    expect(service.listTemplates({ kind: "commercial" }).total).toBe(2);
    expect(service.listTemplates({ active: false }).total).toBe(1);
    expect(service.listTemplates({ active: true }).total).toBe(2);
    const page = service.listTemplates({ limit: 1, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.rows).toHaveLength(1);
    expect(service.listTemplates({ limit: 0, offset: -1 }).rows).toHaveLength(
      3
    );
  });

  test("refuses an invalid template with the fields to correct", () => {
    const { service, template } = setup();
    expect(refusal(() => template({ body: "{{#if}}" }))).toMatchObject({
      code: "invalidInput",
      fields: { body: expect.stringContaining("") },
    });
    expect(
      refusal(() =>
        service.getTemplate(
          "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71" as TemplateId
        )
      ).code
    ).toBe("templateNotFound");
  });

  test("the last template of a code a trigger or an open campaign sends stays", () => {
    const { service, template } = setup();
    const sms = template();
    const mail = template({ channel: "email", subject: "Hazır" });
    service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["sms"],
    });
    service.removeTemplate(mail.id, mail.version);
    expect(
      refusal(() => service.removeTemplate(sms.id, sms.version)).code
    ).toBe("templateInUse");
    const lone = template({ code: "yalniz" });
    service.removeTemplate(lone.id, lone.version);
    expect(service.listTemplates({ code: "yalniz" }).total).toBe(0);
  });

  test("a template a trigger still needs is not turned off, moved to another message, channel or language, nor removed", () => {
    const { service, template, edit } = setup();
    const sms = template();
    const mail = template({ channel: "email", subject: "Hazır" });
    service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["sms"],
    });
    // The e-mail template does not stand in: the trigger sends on SMS only.
    for (const change of [
      () => edit(sms, { isActive: false }),
      () => edit(sms, { code: "baska" }),
      () =>
        edit(sms, {
          channel: "whatsapp",
          whatsapp: { name: "ready", language: "tr", params: [] },
        }),
      // An English one fits nobody whose language has no template of its own, Turkish included.
      () => edit(sms, { locale: "en" }),
      () => service.removeTemplate(sms.id, sms.version),
    ])
      expect(refusal(change)).toEqual({
        code: "templateInUse",
        fields: {},
      });
    expect(service.getTemplate(sms.id)).toEqual(sms);
    // What leaves everyone a template goes through.
    const changed = edit(sms, { body: "Hazır: {{job.no}}" });
    expect(changed.version).toBe(2);
    service.removeTemplate(mail.id, mail.version);
    const english = template({ locale: "en", body: "Ready: {{job.no}}" });
    expect(edit(english, { isActive: false }).isActive).toBe(false);
  });

  test("a person reachable another way, or in a language with a template of its own, keeps a change possible", () => {
    const { service, template, edit } = setup();
    const whatsapp = template({
      channel: "whatsapp",
      whatsapp: { name: "ready", language: "tr", params: [] },
    });
    const sms = template();
    const mail = template({ channel: "email", subject: "Hazır" });
    service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["whatsapp", "sms", "email"],
    });
    // A phone reaches both WhatsApp and SMS: either may go while the other stays.
    const off = edit(whatsapp, { isActive: false });
    expect(off.isActive).toBe(false);
    expect(refusal(() => edit(sms, { isActive: false })).code).toBe(
      "templateInUse"
    );
    // Someone with only an e-mail has nothing but the e-mail template.
    expect(
      refusal(() => service.removeTemplate(mail.id, mail.version)).code
    ).toBe("templateInUse");
    // An English SMS template: the English keep a template when the Turkish one moves to
    // English, but the Turkish do not.
    const english = template({ locale: "en", body: "Ready: {{job.no}}" });
    expect(refusal(() => edit(sms, { locale: "de" })).code).toBe(
      "templateInUse"
    );
    // With the Turkish one back on WhatsApp, the English one may go and the SMS one may move.
    edit(off, { isActive: true });
    service.removeTemplate(english.id, english.version);
    expect(edit(sms, { locale: "de" }).locale).toBe("de");
  });

  test("an English-only message keeps its English template for an English trigger's people", () => {
    const { service, template, edit } = setup();
    const english = template({ locale: "en", body: "Ready: {{job.no}}" });
    service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["sms"],
    });
    expect(refusal(() => edit(english, { isActive: false })).code).toBe(
      "templateInUse"
    );
    // A Turkish one fits everyone: the English one may go then.
    template();
    expect(edit(english, { isActive: false }).isActive).toBe(false);
  });

  test("an unfinished campaign holds its template; a cancelled one no longer does", () => {
    const { service, template, edit, contact } = setup();
    contact({ name: "Ali", phone: "05321234567" });
    const sms = template({ code: "kis", body: "{{recipient.name}}, kış." });
    const list = service.saveAudience({ name: "Herkes", source: "party" });
    const draft = service.saveCampaign({
      name: "Kış",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 5,
    });
    expect(refusal(() => edit(sms, { isActive: false })).code).toBe(
      "templateInUse"
    );
    const started = service.startCampaign(draft.id, draft.version);
    const paused = service.pauseCampaign(started.id, started.version);
    expect(refusal(() => edit(sms, { code: "yaz" })).code).toBe(
      "templateInUse"
    );
    service.cancelCampaign(paused.id, paused.version);
    expect(edit(sms, { code: "yaz" }).code).toBe("yaz");
  });

  test("the last template of a code a trigger names stays even when it is off; another one off may go", () => {
    const { service, template, edit } = setup();
    const sms = template({ isActive: false });
    service.saveTrigger({
      name: "Hazır",
      event: "workorder.work_order.transitioned",
      templateCode: "ready",
      channels: ["sms"],
    });
    expect(
      refusal(() => service.removeTemplate(sms.id, sms.version)).code
    ).toBe("templateInUse");
    expect(refusal(() => edit(sms, { code: "baska" })).code).toBe(
      "templateInUse"
    );
    const mail = template({
      channel: "email",
      subject: "Hazır",
      isActive: false,
    });
    service.removeTemplate(mail.id, mail.version);
    expect(service.listTemplates({ code: "ready" }).total).toBe(1);
  });

  test("previews a template with sample data and a recipient", () => {
    const { service, template, contact } = setup();
    const ali = contact({ name: "Ali Veli", phone: "0532 123 45 67" });
    const saved = template();
    expect(
      service.previewTemplate(
        saved.id,
        { job: { no: "IE-7" } },
        {
          partyType: "party.contact",
          partyId: ali.id,
        }
      )
    ).toEqual({
      subject: null,
      text: "Sayın Ali Veli, IE-7 numaralı işiniz hazır.",
      html: null,
      params: null,
      missing: [],
    });
    expect(service.previewTemplate(saved.id).missing).toEqual(["job.no"]);
  });
});
