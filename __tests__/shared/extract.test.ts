import { describe, expect, test } from "vitest";

import { DEFAULT_EXTRACT_RULES, extractRequest, LIMITS } from "../../lib/index";
import type { ExtractRuleSpec } from "../../lib/index";

const rule = (
  spec: Partial<ExtractRuleSpec> & Pick<ExtractRuleSpec, "field" | "kind">
): ExtractRuleSpec => ({
  id: null,
  pattern: null,
  keywords: [],
  value: null,
  priority: 0,
  ...spec,
});

describe("extractRequest", () => {
  test("reads a phone, an e-mail, a plate and a date with the built-in rules", () => {
    const text =
      "Adım Ayşe, 34 abc 123 plakalı araç. Tel: +90 (532) 123-45-67, e-posta AYSE@Örnek.com.tr; 13/11/2026 uygun.";
    const result = extractRequest(text);
    expect(result.truncated).toBe(false);
    expect(result.fields).toEqual({
      phone: expect.objectContaining({
        value: "+905321234567",
        kind: "phone",
        ruleId: null,
      }),
      email: expect.objectContaining({
        value: "ayse@örnek.com.tr",
        raw: "AYSE@Örnek.com.tr",
      }),
      plate: expect.objectContaining({
        value: "34 ABC 123",
        raw: "34 abc 123",
      }),
      date: expect.objectContaining({ value: "2026-11-13", raw: "13/11/2026" }),
    });
    const plate = result.fields.plate;
    expect(text.slice(plate?.start, plate?.end)).toBe("34 abc 123");
    expect(result.matches.map((match) => match.field)).toEqual([
      "plate",
      "phone",
      "email",
      "date",
    ]);
    expect(DEFAULT_EXTRACT_RULES.map((r) => r.field)).toEqual([
      "phone",
      "email",
      "plate",
      "date",
    ]);
  });

  test("leaves out what only looks like a value", () => {
    const result = extractRequest(
      "Sipariş 12345678901 ve 99 XYZ 12 ile 31.02.2026, plate 06 ib 1234"
    );
    expect(result.fields.phone).toBeUndefined();
    expect(result.fields.date).toBeUndefined();
    expect(result.fields.plate?.value).toBe("06 IB 1234");
  });

  test("reads bugün and yarın only with the company's today", () => {
    expect(extractRequest("yarın gelin").fields.date).toBeUndefined();
    expect(
      extractRequest("Bugün değil, YARIN gelin", undefined, {
        today: "2026-12-31",
      }).matches.map((m) => m.value)
    ).toEqual(["2026-12-31", "2027-01-01"]);
  });

  test("keywords match folded words at word boundaries, phrases too; the highest priority wins", () => {
    const rules = [
      rule({
        field: "cihaz",
        kind: "keyword",
        keywords: ["kombi", "şofben", " ", "su ısıtıcı"],
        priority: 1,
      }),
      rule({
        field: "cihaz",
        kind: "keyword",
        keywords: ["klima"],
        value: "Klima",
        priority: 5,
      }),
    ];
    const result = extractRequest(
      "Kombiler değil; ŞOFBEN ve Su Isıtıcı, sonra klima.",
      rules
    );
    expect(result.fields.cihaz).toMatchObject({ value: "Klima", raw: "klima" });
    expect(result.matches.map((m) => m.raw)).toEqual([
      "ŞOFBEN",
      "Su Isıtıcı",
      "klima",
    ]);
  });

  test("a pattern gives its first group, or the whole match; a broken or empty one finds nothing", () => {
    const rules = [
      rule({ field: "siparis", kind: "pattern", pattern: "no[: ]*(\\d+)" }),
      rule({ field: "kod", kind: "pattern", pattern: "[A-Z]{2}-\\d" }),
      rule({ field: "bos", kind: "pattern", pattern: "x*" }),
      rule({ field: "grup", kind: "pattern", pattern: "a( *)b" }),
      rule({ field: "bozuk", kind: "pattern", pattern: "(" }),
      rule({ field: "hic", kind: "pattern" }),
    ];
    const result = extractRequest("Sipariş no: 42, kod AB-1, a  b", rules);
    expect(result.fields).toEqual({
      siparis: expect.objectContaining({ value: "42" }),
      kod: expect.objectContaining({ value: "AB-1" }),
    });
  });

  test("reads only the first part of a long text", () => {
    const text = `${"x ".repeat(LIMITS.extractText / 2)}05321234567`;
    const result = extractRequest(text);
    expect(result.truncated).toBe(true);
    expect(result.fields.phone).toBeUndefined();
    expect(() => extractRequest(3 as never)).toThrow(TypeError);
  });

  test("matches at the same place are ordered by their end", () => {
    const rules = [
      rule({ field: "uzun", kind: "keyword", keywords: ["su kaçağı"] }),
      rule({ field: "kisa", kind: "keyword", keywords: ["su"] }),
    ];
    expect(
      extractRequest("su kaçağı var", rules).matches.map((m) => m.field)
    ).toEqual(["kisa", "uzun"]);
  });
});
