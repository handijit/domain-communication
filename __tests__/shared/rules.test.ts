import { describe, expect, test } from "vitest";

import {
  addressOf,
  canMoveCampaign,
  commercialFooter,
  compileParts,
  fieldsOfParts,
  isPartyContact,
  isLowScore,
  planCampaign,
  reachableChannels,
  renderParts,
  resolveRecipient,
  sendsOn,
  summarizeScores,
  templateData,
} from "../../lib/index";

const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

describe("recipients", () => {
  test("the caller's values come first, then the contact's", () => {
    const contact = {
      name: "Ali Veli",
      phone: "05321234567",
      email: "ali@ornek.com",
    };
    expect(
      resolveRecipient(
        { partyType: "party.contact", partyId: ID, email: " x@y.co " },
        contact
      )
    ).toEqual({
      partyType: "party.contact",
      partyId: ID,
      name: "Ali Veli",
      phone: "+905321234567",
      email: "x@y.co",
      recipientType: "BIREYSEL",
      locale: "tr",
      data: {},
    });
    expect(
      resolveRecipient(
        {
          name: " ",
          phone: "",
          recipientType: "TACIR",
          locale: "en",
          data: { a: 1 },
        },
        null
      )
    ).toMatchObject({
      name: "",
      phone: null,
      email: null,
      partyType: null,
      recipientType: "TACIR",
      locale: "en",
      data: { a: 1 },
    });
    expect(isPartyContact({ partyType: "party.contact", partyId: " " })).toBe(
      false
    );
    expect(isPartyContact({ partyType: "party.contact", partyId: ID })).toBe(
      true
    );
    expect(isPartyContact({ partyType: "uye.member", partyId: ID })).toBe(
      false
    );
  });

  test("a channel's address and the reachable channels in order", () => {
    const recipient = resolveRecipient({ phone: "05321234567" }, null);
    expect(addressOf(recipient, "whatsapp")).toBe("+905321234567");
    expect(addressOf(recipient, "email")).toBeNull();
    expect(reachableChannels(recipient, ["email", "whatsapp", "sms"])).toEqual([
      "whatsapp",
      "sms",
    ]);
  });
});

describe("rendering", () => {
  test("renders every part with the recipient under recipient and lists the missing fields once", () => {
    const compiled = compileParts({
      channel: "whatsapp",
      syntax: "full",
      subject: "{{konu}}",
      body: "{{recipient.name}} {{eksik}} {{eksik}}",
      html: "<i>{{recipient.name}}</i>",
      whatsapp: {
        name: "t",
        language: "tr",
        params: ["{{recipient.phone}}", "{{eksik2}}"],
      },
    });
    expect(fieldsOfParts(compiled)).toEqual([
      "konu",
      "recipient.name",
      "eksik",
      "recipient.phone",
      "eksik2",
    ]);
    const data = templateData(
      { konu: "K" },
      resolveRecipient(
        { name: "A&B", phone: "05321234567", data: { name: "ezilir" } },
        null
      )
    );
    expect(renderParts(compiled, data)).toEqual({
      subject: "K",
      text: "A&B  ",
      html: "<i>A&amp;B</i>",
      params: ["+905321234567", ""],
      missing: ["eksik", "eksik2"],
    });
  });

  test("the commercial line: per channel, never on WhatsApp, nothing without a profile", () => {
    const sender = { identity: " Örnek ", optOut: { sms: "RET 4609" } };
    expect(commercialFooter(sender, "sms")).toBe("Örnek RET 4609");
    expect(commercialFooter(sender, "email")).toBeNull();
    expect(commercialFooter(sender, "whatsapp")).toBe("");
    expect(commercialFooter(undefined, "sms")).toBeNull();
    const compiled = compileParts({
      channel: "sms",
      syntax: "fields",
      subject: null,
      body: "Merhaba {{#if}}",
      html: null,
      whatsapp: null,
    });
    expect(
      renderParts(
        compiled,
        {},
        { footer: "Örnek RET 4609", today: "2026-11-12" }
      ).text
    ).toBe("Merhaba {{#if}}\nÖrnek RET 4609");
  });
});

describe("satisfaction and campaigns", () => {
  test("counts scores with a rounded mean", () => {
    expect(isLowScore(3)).toBe(true);
    expect(isLowScore(4)).toBe(false);
    expect(isLowScore(4, 4)).toBe(true);
    expect(summarizeScores([5, 4, 4])).toEqual({
      count: 3,
      averageHundredths: 433,
      distribution: [0, 0, 0, 2, 1],
      low: 0,
    });
    expect(summarizeScores([1, 2])).toMatchObject({
      averageHundredths: 150,
      low: 2,
    });
    expect(summarizeScores([5, 4, 4, 4, 4, 4, 4, 4]).averageHundredths).toBe(
      413
    );
  });

  test("the campaign transitions", () => {
    expect(canMoveCampaign("draft", "running")).toBe(true);
    expect(canMoveCampaign("done", "running")).toBe(false);
    expect(canMoveCampaign("paused", "done")).toBe(false);
  });

  test("plans the remaining recipients a capacity a day, today's part used", () => {
    expect(
      planCampaign({
        pending: 5,
        dailyCap: 2,
        from: "2026-11-12",
        sentToday: 1,
        businessDaysOnly: false,
      })
    ).toEqual([
      { date: "2026-11-12", count: 1 },
      { date: "2026-11-13", count: 2 },
      { date: "2026-11-14", count: 2 },
    ]);
    expect(
      planCampaign({
        pending: 2,
        dailyCap: 2,
        from: "2026-11-12",
        sentToday: 2,
        businessDaysOnly: false,
      })
    ).toEqual([{ date: "2026-11-13", count: 2 }]);
    // 1 January is a public holiday, 3 and 4 January 2027 a weekend.
    expect(
      planCampaign({
        pending: 3,
        dailyCap: 1,
        from: "2026-12-31",
        sentToday: 0,
        businessDaysOnly: true,
      })
    ).toEqual([
      { date: "2026-12-31", count: 1 },
      { date: "2027-01-04", count: 1 },
      { date: "2027-01-05", count: 1 },
    ]);
    expect(
      planCampaign({
        pending: 0,
        dailyCap: 1,
        from: "2026-12-31",
        sentToday: 0,
        businessDaysOnly: true,
      })
    ).toEqual([]);
  });

  test("a day past the holiday calendar counts as a business day; other errors propagate", () => {
    expect(sendsOn("2026-11-14", false)).toBe(true);
    expect(sendsOn("2026-11-14", true)).toBe(false);
    expect(sendsOn("2099-06-06", true)).toBe(true);
    expect(() => sendsOn("dün", true)).toThrow(TypeError);
  });
});
