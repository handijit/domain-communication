import { describe, expect, test } from "vitest";

import {
  addressOf,
  compileParts,
  fieldsOfParts,
  isPartyContact,
  isLowScore,
  reachableChannels,
  renderParts,
  resolveRecipient,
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
      locale: "tr",
      data: {},
    });
    expect(
      resolveRecipient(
        {
          name: " ",
          phone: "",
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
      syntax: "full",
      subject: "{{konu}}",
      body: "{{recipient.name}} {{eksik}} {{eksik}} {{recipient.phone}}",
      html: "<i>{{recipient.name}}</i> {{eksik2}}",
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
      text: "A&B   +905321234567",
      html: "<i>A&amp;B</i> ",
      missing: ["eksik", "eksik2"],
    });
  });

  test("a part without the template language is plain text; today and the format are passed on", () => {
    const compiled = compileParts({
      syntax: "fields",
      subject: null,
      body: "Merhaba {{#if}}",
      html: null,
    });
    expect(renderParts(compiled, {}, { today: "2026-11-12" })).toEqual({
      subject: null,
      text: "Merhaba {{#if}}",
      html: null,
      missing: [],
    });
  });
});

describe("satisfaction", () => {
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
});
