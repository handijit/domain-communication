import { describe, expect, test } from "vitest";

import type { SendOutcome } from "../../lib/index";
import { createFakeSender } from "../../lib/testing";
import { NOW, setup, WORK_ORDER } from "../support/communication";

const submitted = (outcome: SendOutcome | undefined) => {
  if (outcome?.status !== "submitted") throw new Error(JSON.stringify(outcome));
  return outcome;
};
const skipped = (outcome: SendOutcome | undefined) => {
  if (outcome?.status !== "skipped") throw new Error(JSON.stringify(outcome));
  return outcome;
};

describe("send", () => {
  test("renders a template for a contact and hands it to the outbox once", () => {
    const { service, template, contact, outbox, events } = setup();
    const ali = contact({ name: "Ali Veli", phone: "0532 123 45 67" });
    template();
    const input = {
      templateCode: "ready",
      recipients: [{ partyType: "party.contact", partyId: ali.id }],
      data: { job: { no: "IE-7" } },
      sourceType: "workorder.work_order",
      sourceId: WORK_ORDER,
      idempotencyKey: "kart-1",
    };
    const first = submitted(service.send(input)[0]);
    expect(first).toMatchObject({ messageStatus: "queued", created: true });
    expect(first.send).toMatchObject({
      channel: "sms",
      templateCode: "ready",
      partyType: "party.contact",
      partyId: ali.id,
      sourceType: "workorder.work_order",
      sourceId: WORK_ORDER,
      commercial: false,
      createdBy: "ayse",
      triggerId: null,
      campaignId: null,
    });
    const message = outbox.message(first.send.id as never);
    expect(message).toMatchObject({
      to: "+905321234567",
      text: "Sayın Ali Veli, IE-7 numaralı işiniz hazır.",
      recipientType: "BIREYSEL",
      commercial: false,
      validUntil: null,
    });
    const again = submitted(service.send(input)[0]);
    expect(again).toMatchObject({ created: false, send: first.send });
    expect(events.filter((event) => event.type === "queued")).toHaveLength(1);
    expect(service.getMessage(first.send.id)).toEqual(first.send);
    expect(() =>
      service.getMessage("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c79" as never)
    ).toThrow(
      expect.objectContaining({
        code: "NOT_FOUND",
        details: { reason: "messageNotFound" },
      })
    );
  });

  test("picks the first channel the person is reachable on with a template, in their language", () => {
    const { service, template, outbox } = setup();
    template({
      channel: "email",
      subject: "{{job.no}} hazır",
      html: "<b>{{recipient.name}}</b>",
    });
    template({
      channel: "email",
      locale: "en",
      subject: "Ready",
      body: "Dear {{recipient.name}}",
    });
    const [mail, english, none, missing] = service.send({
      templateCode: "ready",
      channels: ["sms", "email"],
      recipients: [
        { name: "Ayşe <A>", email: "AYSE@ORNEK.COM", phone: "0532 000 00 01" },
        { name: "John", email: "john@example.com", locale: "en" },
        { name: "Kimse" },
        { name: "Fatma", email: "f@ornek.com" },
      ],
      data: { job: { no: "IE-9" } },
      idempotencyKey: "k",
    });
    const sent = submitted(mail);
    expect(sent.send.channel).toBe("email");
    expect(outbox.message(sent.send.id as never)).toMatchObject({
      subject: "IE-9 hazır",
      html: "<b>Ayşe &lt;A&gt;</b>",
      to: "ayse@ornek.com",
    });
    expect(outbox.message(submitted(english).send.id as never)?.text).toBe(
      "Dear John"
    );
    expect(skipped(none)).toMatchObject({
      reason: "no-address",
      detail: "Kimse için SMS, E-posta adresi yok.",
    });
    expect(submitted(missing).send.channel).toBe("email");
  });

  test("says why a recipient got nothing: no template, missing fields, no sender", () => {
    const { service, template } = setup({
      senderProfile: { identity: "", optOut: {} },
    });
    template();
    template({ code: "ticari", kind: "commercial", body: "İndirim!" });
    const [noTemplate] = service.send({
      templateCode: "yok",
      recipients: [{ phone: "05321234567" }],
      idempotencyKey: "a",
    });
    expect(skipped(noTemplate)).toMatchObject({
      reason: "no-template",
      detail:
        "“yok” mesajının ? kişisine uyan etkin şablonu yok (SMS, WhatsApp).",
    });
    const [missing] = service.send({
      templateCode: "ready",
      recipients: [{ name: "Ali", phone: "05321234567" }],
      idempotencyKey: "b",
    });
    expect(skipped(missing)).toMatchObject({
      reason: "missing-data",
      detail:
        "“ready” şablonunun okuduğu alanların gönderimin kendi verisinde değeri yok: job.no.",
    });
    const [noSender] = service.send({
      templateCode: "ticari",
      recipients: [{ name: "Ali", phone: "05321234567" }],
      idempotencyKey: "c",
    });
    expect(skipped(noSender).reason).toBe("no-sender");
  });

  test("a commercial message carries the sender's line and waits for consent", () => {
    const { service, template, outbox, consent, contact } = setup();
    template({
      code: "kampanya",
      kind: "commercial",
      body: "Kışa özel %20 indirim.",
    });
    template({
      code: "kampanya",
      kind: "commercial",
      channel: "email",
      subject: "İndirim",
      body: "Kışa özel. Örnek Ltd. MERSİS: 0123456789012345 Listeden çıkmak için yanıtlayın: RET.",
      html: "<p>Kışa özel</p>",
    });
    const firma = contact({
      name: "Toptan AŞ",
      entity: "company",
      email: "info@toptan.com",
    });
    consent("+905321234567");
    consent("info@toptan.com");
    const [withConsent, without, company] = service.send({
      templateCode: "kampanya",
      recipients: [
        { phone: "05321234567" },
        { phone: "05329999999" },
        { partyType: "party.contact", partyId: firma.id },
      ],
      idempotencyKey: "kis",
    });
    const ok = submitted(withConsent);
    expect(ok.messageStatus).toBe("queued");
    expect(outbox.message(ok.send.id as never)?.text).toBe(
      "Kışa özel %20 indirim.\nÖrnek Ltd. MERSİS: 0123456789012345 RET yazıp 4609'a gönderin."
    );
    expect(skipped(without)).toMatchObject({
      reason: "no-consent",
      detail:
        "? kişisinin SMS için ticari ileti izni yok; ticari ileti kuyruğa alınmadı.",
    });
    const mail = submitted(company);
    const stored = outbox.message(mail.send.id as never);
    expect(stored).toMatchObject({
      recipientType: "BIREYSEL",
      commercial: true,
    });
    expect(stored?.text).not.toContain("\n");
    expect(stored?.html).toBe(
      "<p>Kışa özel</p>\n<p>Örnek Ltd. MERSİS: 0123456789012345 Listeden çıkmak için yanıtlayın: RET.</p>"
    );
  });

  test("a footer is added to the HTML too, and a WhatsApp template carries its parameters", () => {
    const { service, template, outbox, consent } = setup();
    consent("a@b.co");
    consent("+905321234567");
    template({
      code: "k",
      kind: "commercial",
      channel: "email",
      subject: "İndirim",
      body: "Kış",
      html: "<p>Kış</p>",
    });
    template({
      code: "k",
      kind: "commercial",
      channel: "whatsapp",
      body: "WhatsApp kış",
      whatsapp: {
        name: "kis",
        language: "tr",
        params: ["{{recipient.name}}", "{{oran}}"],
      },
    });
    template({
      code: "w",
      channel: "whatsapp",
      body: "Bilgi",
      whatsapp: { name: "bilgi", language: "en_US", params: [] },
      validHours: 24,
    });
    const [mail, whatsapp, plain] = [
      ...service.send({
        templateCode: "k",
        channels: ["email"],
        recipients: [{ email: "a@b.co" }],
        idempotencyKey: "1",
      }),
      ...service.send({
        templateCode: "k",
        channels: ["whatsapp"],
        recipients: [{ name: "Ali", phone: "05321234567" }],
        data: { oran: "%20" },
        idempotencyKey: "2",
      }),
      ...service.send({
        templateCode: "w",
        channels: ["whatsapp"],
        recipients: [{ phone: "05321234567" }],
        idempotencyKey: "3",
      }),
    ];
    expect(outbox.message(submitted(mail).send.id as never)?.html).toBe(
      "<p>Kış</p>\n<p>Örnek Ltd. MERSİS: 0123456789012345 Listeden çıkmak için yanıtlayın: RET.</p>"
    );
    expect(outbox.message(submitted(whatsapp).send.id as never)).toMatchObject({
      text: "WhatsApp kış",
      whatsapp: {
        name: "kis",
        language: "tr",
        params: ["Ali", "%20"],
        headerText: null,
      },
    });
    const info = outbox.message(submitted(plain).send.id as never);
    expect(info.whatsapp).toEqual({
      name: "bilgi",
      language: "en_US",
      params: [],
      headerText: null,
    });
    const hours = (Date.parse(info.validUntil as string) - NOW) / 3_600_000;
    expect(hours).toBeGreaterThanOrEqual(24);
    expect(hours).toBeLessThan(24.001);
  });

  test("an explicit validity wins, and a past one expires the message", () => {
    const { service, template } = setup();
    template({ body: "Merhaba", validHours: 24 });
    const [late] = service.send({
      templateCode: "ready",
      recipients: [{ phone: "05321234567" }],
      validUntil: "2026-11-11T00:00:00.000Z",
      idempotencyKey: "eski",
    });
    expect(submitted(late).messageStatus).toBe("expired");
  });

  test("refuses a send without its key, its code or a channel", () => {
    const { service } = setup();
    expect(() =>
      service.send({
        templateCode: "",
        recipients: [],
        channels: [],
        idempotencyKey: " ",
      })
    ).toThrow(
      expect.objectContaining({
        code: "INVALID",
        details: { reason: "invalidInput" },
        fields: [
          { field: "idempotencyKey", message: "Bu alan zorunludur." },
          { field: "templateCode", message: "Bu alan zorunludur." },
          { field: "channels", message: "En az bir kanal seçin." },
        ],
      })
    );
  });

  test("a cari recipient without the contacts port is refused", () => {
    const { service, template } = setup({ withoutContacts: true });
    template();
    expect(() =>
      service.send({
        templateCode: "ready",
        recipients: [
          {
            partyType: "party.contact",
            partyId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
          },
        ],
        idempotencyKey: "x",
      })
    ).toThrow(
      expect.objectContaining({
        details: expect.objectContaining({ reason: "noContacts" }),
      })
    );
  });
});

describe("the outbound port (domain-reminder's ReminderSender)", () => {
  test("writes a composed message to the outbox and logs it on the person", () => {
    const { service, contact, outbox } = setup();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    const queued = service.outbound.send({
      channel: "sms",
      to: "0532 123 45 67",
      recipientType: "BIREYSEL",
      partyType: "party.contact",
      partyId: ali.id,
      subject: "yok sayılır",
      text: "Yarın randevunuz var.",
      validUntil: "2026-11-13T21:00:00.000Z",
      sourceType: "workorder.work_order",
      sourceId: WORK_ORDER,
      idempotencyKey: "reminder:1",
    });
    expect(queued).toEqual({ status: "queued" });
    const timeline = service.timeline({
      partyType: "party.contact",
      partyId: ali.id,
    });
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      kind: "message",
      message: {
        templateCode: null,
        sourceId: WORK_ORDER,
        to: "+905321234567",
        idempotencyKey: "outbound:reminder:1",
      },
    });
    expect(outbox.messages().total).toBe(1);
  });

  test("answers skipped without an address, consent or the sender's line, and for an expired message", () => {
    const { service, consent } = setup();
    expect(
      service.outbound.send({
        channel: "sms",
        to: "12",
        text: "x",
        idempotencyKey: "bad",
      })
    ).toEqual({ status: "skipped", reason: "? için SMS adresi yok." });
    expect(
      service.outbound.send({
        channel: "email",
        to: "A@B.CO",
        text: "x",
        commercial: true,
        idempotencyKey: "nc",
      })
    ).toEqual({
      status: "skipped",
      reason:
        "? kişisinin E-posta için ticari ileti izni yok; ticari ileti kuyruğa alınmadı.",
    });
    consent("a@b.co");
    expect(
      service.outbound.send({
        channel: "email",
        to: "A@B.CO",
        text: "x",
        commercial: true,
        idempotencyKey: "nc",
      })
    ).toEqual({ status: "queued" });
    expect(
      service.outbound.send({
        channel: "whatsapp",
        to: "05321234567",
        text: "x",
        commercial: true,
        idempotencyKey: "w",
        template: {
          name: "t",
          language: "tr",
          body: { ad: "Ali" },
          headerText: "H",
        },
      })
    ).toMatchObject({
      status: "skipped",
      reason: expect.stringContaining("WhatsApp"),
    });
    expect(
      service.outbound.send({
        channel: "sms",
        to: "05321234567",
        text: "geç",
        validUntil: "2026-01-01T00:00:00.000Z",
        idempotencyKey: "late",
      })
    ).toEqual({
      status: "skipped",
      reason: "Geçerlilik süresi dolduğu için gönderilmedi.",
    });
    const plain = setup({ senderProfile: undefined });
    expect(
      plain.service.outbound.send({
        channel: "sms",
        to: "05321234567",
        text: "x",
        commercial: true,
        idempotencyKey: "s",
      })
    ).toEqual({
      status: "skipped",
      reason:
        "Ticari ileti için gönderen bilgisi ve SMS ret satırı ayarlanmamış.",
    });
  });

  test("keeps a WhatsApp template's parameters, positional or named, and answers sent once it went", async () => {
    const { service, consent, outbox } = setup({ sender: createFakeSender() });
    consent("+905321234567");
    const named = {
      channel: "whatsapp" as const,
      to: "05321234567",
      text: "x",
      template: {
        name: "t",
        language: "tr",
        body: { ad: "Ali" },
        headerText: "H",
      },
      idempotencyKey: "n",
    };
    expect(service.outbound.send(named)).toEqual({ status: "queued" });
    service.outbound.send({
      channel: "whatsapp",
      to: "05321234567",
      text: "y",
      template: { name: "t", language: "tr", body: ["1"] },
      idempotencyKey: "p",
    });
    service.outbound.send({
      channel: "whatsapp",
      to: "05321234567",
      text: "z",
      template: { name: "t", language: "tr" },
      idempotencyKey: "e",
    });
    expect(outbox.messages().rows.map((row) => row.whatsapp)).toEqual([
      { name: "t", language: "tr", params: [], headerText: null },
      { name: "t", language: "tr", params: ["1"], headerText: null },
      { name: "t", language: "tr", params: { ad: "Ali" }, headerText: "H" },
    ]);
    await service.dispatchOutbox();
    expect(service.outbound.send(named)).toEqual({ status: "sent" });
  });
});
