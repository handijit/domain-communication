import { addDays } from "@handijitcom/date";
import {
  foldTurkish,
  isLicensePlate,
  normalizePhone,
  parseDateTr,
} from "@handijitcom/tr";

import type {
  ExtractedValue,
  ExtractResult,
  ExtractRuleSpec,
} from "../types/model";
import { LIMITS } from "./constants";

// Rule-based request extraction: a pasted text (a WhatsApp message, an e-mail) is read for a
// phone number, an e-mail address, a licence plate, a date and the program's own words and
// patterns, each into a field of the request. No guessing beyond the rules: a program that has
// `connect-yz` offers its suggestion beside this one, on a confirmation screen.

/** The built-in rules a program starts with: `phone`, `email`, `plate` and `date`. */
const DEFAULT_EXTRACT_RULES: readonly ExtractRuleSpec[] = [
  {
    id: null,
    field: "phone",
    kind: "phone",
    pattern: null,
    keywords: [],
    value: null,
    priority: 0,
  },
  {
    id: null,
    field: "email",
    kind: "email",
    pattern: null,
    keywords: [],
    value: null,
    priority: 0,
  },
  {
    id: null,
    field: "plate",
    kind: "plate",
    pattern: null,
    keywords: [],
    value: null,
    priority: 0,
  },
  {
    id: null,
    field: "date",
    kind: "date",
    pattern: null,
    keywords: [],
    value: null,
    priority: 0,
  },
];

/** A candidate before it becomes a value: where it is and what it reads as. */
type Candidate = { raw: string; value: string; start: number };

// A run of digits with the separators people type between them, starting with a digit or "+".
const PHONE_RUN = /\+?\d[\d\s().-]{7,18}\d/g;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
// A province code, then letters and digits with optional spaces; `isLicensePlate` decides.
const PLATE_RUN =
  /(?<![\p{L}\p{N}])\d{2}\s?[\p{L}]{1,3}\s?\d{2,5}(?![\p{L}\p{N}])/gu;
const DOTTED_DATE = /(?<!\d)\d{1,2}[./]\d{1,2}[./]\d{4}(?!\d)/g;
const TURKEY_OFFSET_MS = 3 * 3_600_000;
const RELATIVE_DAYS: Readonly<Record<string, number>> = {
  bugun: 0,
  yarin: 1,
};
const WORD = /[\p{L}\p{N}]+/gu;

const each = (pattern: RegExp, text: string): RegExpExecArray[] => [
  ...text.matchAll(new RegExp(pattern.source, pattern.flags)),
];

const phones = (text: string): Candidate[] =>
  each(PHONE_RUN, text).flatMap((match) => {
    const value = normalizePhone(match[0]);
    return value === undefined
      ? []
      : [{ raw: match[0], value, start: match.index }];
  });

const emails = (text: string): Candidate[] =>
  each(EMAIL, text).map((match) => ({
    raw: match[0],
    value: match[0].toLowerCase(),
    start: match.index,
  }));

/**
 * A plate as it is written on the plate: `34 ABC 123`. Plates use Latin letters without Ç, Ğ,
 * İ, Ö, Ş and Ü, so the plain (not the Turkish) upper case is the right one: "ib" is "IB".
 */
const plateText = (raw: string): string => {
  const compact = raw.replace(/\s+/g, "").toUpperCase();
  const [, province, letters, digits] = /^(\d{2})(\D+)(\d+)$/.exec(
    compact
  ) as RegExpExecArray;
  return `${province as string} ${letters as string} ${digits as string}`;
};

const plates = (text: string): Candidate[] =>
  each(PLATE_RUN, text).flatMap((match) =>
    isLicensePlate(match[0])
      ? [{ raw: match[0], value: plateText(match[0]), start: match.index }]
      : []
  );

/** A written day (`1.2.2026`, `01/02/2026`) as an ISO calendar date, or null when it does not exist. */
const isoDay = (written: string): string | null => {
  const [day, month, year] = written.split(/[./]/) as [string, string, string];
  const start = parseDateTr(
    `${day.padStart(2, "0")}.${month.padStart(2, "0")}.${year}`
  );
  // `parseDateTr` answers the start of the day in Türkiye time (UTC+03:00).
  return start === undefined
    ? null
    : new Date(start.getTime() + TURKEY_OFFSET_MS).toISOString().slice(0, 10);
};

const dates = (text: string, today: string | undefined): Candidate[] => {
  const found = each(DOTTED_DATE, text).flatMap((match) => {
    const value = isoDay(match[0]);
    return value === null ? [] : [{ raw: match[0], value, start: match.index }];
  });
  if (today !== undefined)
    for (const match of each(WORD, text)) {
      const offset = RELATIVE_DAYS[foldTurkish(match[0])];
      if (offset !== undefined)
        found.push({
          raw: match[0],
          value: addDays(today, offset),
          start: match.index,
        });
    }
  return found;
};

/**
 * The words of the text with their place, folded (`foldTurkish`), so that a keyword matches
 * "KOMBİ", "kombi" and "Kombı" alike, at word boundaries.
 */
const keywordHits = (text: string, rule: ExtractRuleSpec): Candidate[] => {
  const words = each(WORD, text).map((match) => ({
    folded: foldTurkish(match[0]),
    start: match.index,
    end: match.index + match[0].length,
  }));
  const found: Candidate[] = [];
  for (const keyword of rule.keywords) {
    const parts = foldTurkish(keyword).match(WORD) ?? [];
    if (parts.length === 0) continue;
    for (let index = 0; index + parts.length <= words.length; index += 1) {
      if (
        parts.every((part, offset) => words[index + offset]?.folded === part)
      ) {
        const first = words[index] as { start: number };
        const last = words[index + parts.length - 1] as { end: number };
        const raw = text.slice(first.start, last.end);
        found.push({ raw, value: rule.value ?? raw, start: first.start });
      }
    }
  }
  return found;
};

/** A repetition's choices at one place: `?` two, `{2,5}` four, an open one half a piece. */
const choices = (low: number, high: number): number =>
  Math.min(high - low + 1, LIMITS.patternPiece / 2);

// A repetition in the u-mode syntax: `*`, `+`, `?`, `{n}`, `{n,}`, `{n,m}`, each perhaps lazy.
const QUANTIFIER = /^(?:([*+?])|\{(\d+)(,(\d*))?\})\??/u;
// A group's opening: `(`, `(?:`, `(?=`, `(?!`, `(?<=`, `(?<!`, `(?<name>`, `(?i:`.
const GROUP = /^\((?:\?(?:<=|<!|<[^>]*>|[=!]|[a-z-]*:))?/u;

/**
 * Whether a user's pattern (one that compiles with the `u` flag) may backtrack without bound,
 * which would hold the single-threaded data process and every database call with it: a
 * backreference (`\1`, `\k<ad>`), a repeated group that holds a repetition or an alternative
 * (`(a+)+`, `(a|a)+`, `(a?)+`), or more than `LIMITS.patternCost` tries at one place
 * (`a*a*a*x`). Conservative: a pattern it refuses can always be written more plainly.
 */
const riskyPattern = (pattern: string): boolean => {
  type Group = { varies: boolean; branches: boolean };
  const groups: Group[] = [{ varies: false, branches: false }];
  let closed: Group | null = null;
  let cost = 1;
  let index = 0;
  while (index < pattern.length) {
    const top = groups[groups.length - 1] as Group;
    const char = pattern[index] as string;
    const rest = pattern.slice(index);
    const quantifier = QUANTIFIER.exec(rest);
    if (quantifier !== null) {
      const [text, sign, min, comma, max] = quantifier;
      const low = sign === undefined ? Number(min) : sign === "+" ? 1 : 0;
      const high =
        sign === "?"
          ? 1
          : sign !== undefined || max === ""
            ? Infinity
            : comma === undefined
              ? low
              : Number(max);
      if (high > 1 && closed !== null && (closed.varies || closed.branches))
        return true;
      if (low !== high) top.varies = true;
      cost *= choices(low, high);
      if (cost > LIMITS.patternCost) return true;
      index += text.length;
    } else if (char === "\\") {
      const next = pattern[index + 1] as string;
      if (/[1-9k]/u.test(next)) return true;
      // `\p{L}` and `\u{1F600}` carry braces that are not a repetition.
      index =
        pattern[index + 2] === "{" && /[pPu]/u.test(next)
          ? pattern.indexOf("}", index) + 1
          : index + 2;
    } else if (char === "[") {
      index += 1;
      while (pattern[index] !== "]") index += pattern[index] === "\\" ? 2 : 1;
      index += 1;
    } else if (char === "(") {
      groups.push({ varies: false, branches: false });
      index += (GROUP.exec(rest) as RegExpExecArray)[0].length;
    } else if (char === ")") {
      const group = groups.pop() as Group;
      const parent = groups[groups.length - 1] as Group;
      parent.varies ||= group.varies;
      parent.branches ||= group.branches;
      closed = group;
      index += 1;
      continue;
    } else {
      if (char === "|") top.branches = true;
      index += 1;
    }
    closed = null;
  }
  return false;
};

/**
 * The pieces a user's pattern reads: each line, a line longer than `LIMITS.patternPiece` cut
 * after its last space within the limit (or at the limit when it has none), with its place.
 */
const piecesOf = (text: string): { text: string; start: number }[] => {
  const pieces: { text: string; start: number }[] = [];
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    let start = line.index;
    let rest = line[0];
    while (rest.length > LIMITS.patternPiece) {
      const space = rest.slice(0, LIMITS.patternPiece).search(/\s\S*$/u);
      const cut = space > 0 ? space + 1 : LIMITS.patternPiece;
      pieces.push({ text: rest.slice(0, cut), start });
      start += cut;
      rest = rest.slice(cut);
    }
    pieces.push({ text: rest, start });
  }
  return pieces;
};

/**
 * A user's pattern over the text, piece by piece (`piecesOf`): `^` and `$` are a line's ends,
 * and a match does not cross a line or a piece. A pattern that does not compile, or that could
 * backtrack without bound (`riskyPattern`, from a row written before the check), finds nothing.
 */
const patternHits = (text: string, rule: ExtractRuleSpec): Candidate[] => {
  let pattern: RegExp;
  try {
    pattern = new RegExp(rule.pattern ?? "", "giu");
  } catch {
    return [];
  }
  if (riskyPattern(pattern.source)) return [];
  return piecesOf(text).flatMap((piece) =>
    [...piece.text.matchAll(pattern)].flatMap((match) => {
      if (match[0] === "") return [];
      const value = (match[1] ?? match[0]).trim();
      return value === ""
        ? []
        : [{ raw: match[0], value, start: piece.start + match.index }];
    })
  );
};

const candidatesOf = (
  text: string,
  rule: ExtractRuleSpec,
  today: string | undefined
): Candidate[] => {
  switch (rule.kind) {
    case "phone":
      return phones(text);
    case "email":
      return emails(text);
    case "plate":
      return plates(text);
    case "date":
      return dates(text, today);
    case "keyword":
      return keywordHits(text, rule);
    default:
      return patternHits(text, rule);
  }
};

/**
 * Reads a text with the rules: every match, and for each field the first match of the rule
 * with the highest priority (in the order of the text within one rule). Only the first
 * `LIMITS.extractText` characters are read. `today` (the company's day, `YYYY-MM-DD`) lets
 * "bugün" and "yarın" be read as dates.
 */
const extractRequest = (
  text: string,
  rules: readonly ExtractRuleSpec[] = DEFAULT_EXTRACT_RULES,
  options: { today?: string } = {}
): ExtractResult => {
  if (typeof text !== "string")
    throw new TypeError("extractRequest: expected the text as a string");
  const truncated = text.length > LIMITS.extractText;
  const read = truncated ? text.slice(0, LIMITS.extractText) : text;
  const ordered = [...rules].sort((a, b) => b.priority - a.priority);
  const fields: Record<string, ExtractedValue> = {};
  const matches: ExtractedValue[] = [];
  for (const rule of ordered) {
    const found = candidatesOf(read, rule, options.today)
      .sort((a, b) => a.start - b.start)
      .map((candidate): ExtractedValue => ({
        field: rule.field,
        value: candidate.value,
        raw: candidate.raw,
        start: candidate.start,
        end: candidate.start + candidate.raw.length,
        kind: rule.kind,
        ruleId: rule.id,
      }));
    matches.push(...found);
    const first = found[0];
    if (first !== undefined && !Object.hasOwn(fields, rule.field))
      fields[rule.field] = first;
  }
  matches.sort((a, b) => a.start - b.start || a.end - b.end);
  return { fields, matches, truncated };
};

export { DEFAULT_EXTRACT_RULES, extractRequest, riskyPattern };
