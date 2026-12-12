import { fillText } from "@handijitcom/app-kit";
import { isId, isInstant } from "@handijitcom/data";
import type { TemplateError } from "@handijitcom/doc-template";
import { compileFormula } from "@handijitcom/formula";
import type { FormulaIssue } from "@handijitcom/formula";
import { isTimeOfDay } from "@handijitcom/date";

import type {
  AudienceInput,
  CampaignInput,
  Channel,
  EventDefinition,
  ExtractRuleInput,
  InteractionInput,
  PartyRef,
  SatisfactionInput,
  SatisfactionPatch,
  TemplateInput,
  TemplateSubject,
  TriggerInput,
  WhatsappSpec,
} from "../types/model";
import {
  CAMPAIGN_ORDERS,
  CHANNELS,
  DIRECTIONS,
  EXTRACT_KINDS,
  INTERACTION_CHANNELS,
  LIMITS,
  SCORE_RANGE,
  TEMPLATE_KINDS,
  TEMPLATE_SYNTAXES,
} from "./constants";
import type { FieldErrors } from "./errors";
import { riskyPattern } from "./extract";
import { compileParts } from "./render";
import type { CommunicationTexts } from "./texts";

// The checks of every input, as field errors in the user's words: a form shows them under its
// fields and the service refuses with them (`invalidInput`). Pure: no database, no clock.

const CODE = /^[a-z][a-z0-9_]*$/;
const LOCALE = /^[a-z]{2}(?:_[A-Z]{2})?$/;
const RECORD_TYPE = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
const WHATSAPP_NAME = /^[a-z0-9_]{1,512}$/;
const FIELD = /^[\p{L}_][\p{L}\p{N}_]*$/u;

const isText = (value: unknown): value is string => typeof value === "string";
const blank = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (isText(value) && value.trim() === "");

/** A required text of at most `max` characters. */
const requiredText = (
  value: unknown,
  max: number,
  texts: CommunicationTexts
): string | undefined => {
  if (!isText(value) || value.trim() === "") return texts.validation.required;
  return value.trim().length > max
    ? fillText(texts.validation.tooLong, { max })
    : undefined;
};

/** An optional text of at most `max` characters. */
const optionalText = (
  value: unknown,
  max: number,
  texts: CommunicationTexts
): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isText(value)) return texts.validation.invalidChoice;
  return value.trim().length > max
    ? fillText(texts.validation.tooLong, { max })
    : undefined;
};

const choice = (
  value: unknown,
  options: readonly string[],
  texts: CommunicationTexts
): string | undefined =>
  isText(value) && options.includes(value)
    ? undefined
    : texts.validation.invalidChoice;

const code = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined => {
  if (blank(value)) return texts.validation.required;
  return isText(value) && value.length <= LIMITS.code && CODE.test(value)
    ? undefined
    : fillText(texts.validation.invalidCode, { max: LIMITS.code });
};

/** A record type, `<package>.<entity>` (data contract §3.2). */
const recordType = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined =>
  isText(value) && value.length <= LIMITS.recordType && RECORD_TYPE.test(value)
    ? undefined
    : texts.validation.invalidRecordType;

const id = (value: unknown, texts: CommunicationTexts): string | undefined =>
  isText(value) && isId(value) ? undefined : texts.validation.invalidId;

/** A record type with its id, both or neither. */
const reference = (
  fields: FieldErrors,
  typeField: string,
  idField: string,
  type: unknown,
  value: unknown,
  texts: CommunicationTexts,
  required = false
): void => {
  if (!required && blank(type) && blank(value)) return;
  fields[typeField] = recordType(type, texts);
  fields[idField] = id(value, texts);
};

const hours = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined =>
  value === undefined ||
  value === null ||
  (Number.isSafeInteger(value) &&
    (value as number) >= 1 &&
    (value as number) <= LIMITS.validHours)
    ? undefined
    : fillText(texts.validation.invalidHours, { max: LIMITS.validHours });

const channelList = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined => {
  if (!Array.isArray(value) || value.length === 0)
    return texts.validation.noChannel;
  if (value.some((item) => !CHANNELS.includes(item as Channel)))
    return texts.validation.invalidChoice;
  return new Set(value).size === value.length
    ? undefined
    : texts.validation.duplicateChannel;
};

/**
 * Whether a subject declares the field a template reads: the variable itself, or a field inside
 * it (`match.time` under `match`, `squad[].name` under `squad`). The recipient's own fields (`recipient`)
 * belong to every template.
 */
const declares = (subject: TemplateSubject, field: string): boolean =>
  field === "recipient" ||
  field.startsWith("recipient.") ||
  Object.keys(subject.variables).some(
    (name) =>
      field === name ||
      field.startsWith(`${name}.`) ||
      field.startsWith(`${name}[`)
  );

/**
 * The template's parts compile: the first `TemplateError` is shown under its part. With a
 * subject, a part that reads a variable the subject does not declare is shown too.
 */
const compileCheck = (
  fields: FieldErrors,
  input: TemplateInput,
  texts: CommunicationTexts,
  subject: TemplateSubject | null
): void => {
  const parts: [string, string | null | undefined][] = [
    ["subject", input.subject],
    ["body", input.body],
    ["html", input.html],
    ...(Array.isArray(input.whatsapp?.params)
      ? (input.whatsapp as WhatsappSpec).params
      : []
    ).map((param, index): [string, string] => [
      `whatsapp.params.${index}`,
      param,
    ]),
  ];
  for (const [field, source] of parts) {
    if (source === undefined || source === null || fields[field] !== undefined)
      continue;
    let read: readonly string[];
    try {
      read = compileParts({
        channel: input.channel,
        syntax: input.syntax ?? "full",
        subject: null,
        body: source,
        html: null,
        whatsapp: null,
      }).body.fields;
    } catch (error) {
      // Every part reached here is a string (its own check ran first): only the template
      // language can refuse it.
      fields[field] = (error as TemplateError).message;
      continue;
    }
    const undeclared =
      subject === null ? [] : read.filter((name) => !declares(subject, name));
    if (undeclared.length > 0)
      fields[field] = fillText(texts.validation.undeclaredFields, {
        fields: undeclared.join(", "),
      });
  }
};

/**
 * Checks a template. Given the program's `subjects`, a template of a subject must name one of
 * them and read only its variables (and `recipient`); without them only the subject's form is
 * checked.
 */
const validateTemplateInput = (
  input: TemplateInput,
  texts: CommunicationTexts,
  subjects?: Readonly<Record<string, TemplateSubject>>
): FieldErrors => {
  const fields: FieldErrors = {};
  fields.code = code(input.code, texts);
  fields.channel = choice(input.channel, CHANNELS, texts);
  fields.locale =
    input.locale === undefined ||
    (isText(input.locale) && LOCALE.test(input.locale))
      ? undefined
      : texts.validation.invalidLocale;
  fields.name = requiredText(input.name, LIMITS.name, texts);
  fields.kind = choice(input.kind, TEMPLATE_KINDS, texts);
  fields.syntax =
    input.syntax === undefined
      ? undefined
      : choice(input.syntax, TEMPLATE_SYNTAXES, texts);
  fields.subject = optionalText(input.subject, LIMITS.subject, texts);
  fields.body = requiredText(input.body, LIMITS.body, texts);
  fields.html = optionalText(input.html, LIMITS.body, texts);
  fields.validHours = hours(input.validHours, texts);
  fields.note = optionalText(input.note, LIMITS.note, texts);
  let subject: TemplateSubject | null = null;
  if (!blank(input.subjectType)) {
    fields.subjectType = recordType(input.subjectType, texts);
    if (fields.subjectType === undefined && subjects !== undefined) {
      if (Object.hasOwn(subjects, input.subjectType as string))
        subject = subjects[input.subjectType as string] as TemplateSubject;
      else
        fields.subjectType = fillText(texts.validation.unknownSubject, {
          subject: input.subjectType as string,
        });
    }
  }
  const channel = input.channel;
  if (channel === "email" && blank(input.subject))
    fields.subject ??= texts.validation.subjectRequired;
  if (channel !== "email") {
    const only = fillText(texts.validation.notOnChannel, {
      channel: texts.channels.email,
    });
    if (!blank(input.subject)) fields.subject ??= only;
    if (!blank(input.html)) fields.html ??= only;
  }
  const whatsapp = input.whatsapp ?? null;
  if (channel === "whatsapp") {
    if (whatsapp === null || blank(whatsapp.name))
      fields["whatsapp.name"] = texts.validation.whatsappRequired;
    else if (!WHATSAPP_NAME.test(whatsapp.name))
      fields["whatsapp.name"] = texts.validation.invalidWhatsappName;
    if (whatsapp !== null) {
      fields["whatsapp.language"] =
        isText(whatsapp.language) && LOCALE.test(whatsapp.language)
          ? undefined
          : texts.validation.invalidLocale;
      if (!Array.isArray(whatsapp.params))
        fields["whatsapp.params"] = texts.validation.invalidChoice;
      else if (whatsapp.params.length > LIMITS.keywords)
        fields["whatsapp.params"] = fillText(texts.validation.tooMany, {
          max: LIMITS.keywords,
        });
      else
        whatsapp.params.forEach((param, index) => {
          fields[`whatsapp.params.${index}`] = requiredText(
            param,
            LIMITS.subject,
            texts
          );
        });
    }
  } else if (whatsapp !== null) {
    fields["whatsapp.name"] = fillText(texts.validation.notOnChannel, {
      channel: texts.channels.whatsapp,
    });
  }
  if (fields.syntax === undefined && fields.channel === undefined)
    compileCheck(fields, input, texts, subject);
  return fields;
};

/** Checks a trigger against the program's events. */
const validateTriggerInput = (
  input: TriggerInput,
  events: Readonly<Record<string, EventDefinition>>,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  fields.name = requiredText(input.name, LIMITS.name, texts);
  fields.templateCode = code(input.templateCode, texts);
  fields.channels = channelList(input.channels, texts);
  fields.validHours = hours(input.validHours, texts);
  fields.note = optionalText(input.note, LIMITS.note, texts);
  const event =
    isText(input.event) && Object.hasOwn(events, input.event)
      ? (events[input.event] as EventDefinition)
      : null;
  fields.event =
    event === null
      ? blank(input.event)
        ? texts.validation.required
        : fillText(texts.errors.unknownEvent, { event: String(input.event) })
      : undefined;
  if (!blank(input.status)) {
    if (!isText(input.status) || input.status.length > LIMITS.status)
      fields.status = texts.validation.invalidChoice;
    else if (
      event?.statuses !== undefined &&
      !event.statuses.includes(input.status)
    )
      fields.status = fillText(texts.validation.invalidStatus, {
        status: input.status,
      });
  }
  if (!blank(input.stage)) {
    if (!isText(input.stage) || input.stage.length > LIMITS.stage)
      fields.stage = texts.validation.invalidChoice;
    else if (
      event?.stages !== undefined &&
      !event.stages.includes(input.stage.trim())
    )
      fields.stage = fillText(texts.validation.invalidStage, {
        stage: input.stage.trim(),
      });
  }
  if (!blank(input.condition)) {
    if (!isText(input.condition) || input.condition.length > LIMITS.condition)
      fields.condition = fillText(texts.validation.tooLong, {
        max: LIMITS.condition,
      });
    else if (event !== null) {
      const compiled = compileFormula(input.condition, {
        result: { type: "boolean" },
        ...(event.variables === undefined
          ? {}
          : { variables: event.variables }),
      });
      if (!compiled.ok)
        fields.condition = fillText(texts.validation.invalidCondition, {
          detail: (compiled.issues[0] as FormulaIssue).message,
        });
    }
  }
  return fields;
};

const partyList = (
  fields: FieldErrors,
  field: string,
  value: unknown,
  texts: CommunicationTexts
): void => {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    fields[field] = texts.validation.invalidChoice;
    return;
  }
  if (value.length > LIMITS.listedParties) {
    fields[field] = fillText(texts.validation.tooMany, {
      max: LIMITS.listedParties,
    });
    return;
  }
  const bad = (value as PartyRef[]).find(
    (party) =>
      typeof party !== "object" ||
      party === null ||
      recordType(party.partyType, texts) !== undefined ||
      id(party.partyId, texts) !== undefined
  );
  if (bad !== undefined) fields[field] = texts.validation.invalidId;
};

const isPlainObject = (value: unknown): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks a broadcast list (the source's own check runs in the service). */
const validateAudienceInput = (
  input: AudienceInput,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  fields.name = requiredText(input.name, LIMITS.name, texts);
  fields.source = code(input.source, texts);
  fields.filter =
    input.filter === undefined || isPlainObject(input.filter)
      ? undefined
      : texts.validation.notAnObject;
  partyList(fields, "include", input.include, texts);
  partyList(fields, "exclude", input.exclude, texts);
  fields.note = optionalText(input.note, LIMITS.note, texts);
  return fields;
};

/** Checks a campaign draft. */
const validateCampaignInput = (
  input: CampaignInput,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  fields.name = requiredText(input.name, LIMITS.name, texts);
  fields.templateCode = code(input.templateCode, texts);
  fields.audienceId = id(input.audienceId, texts);
  fields.channels =
    input.channels === undefined
      ? undefined
      : channelList(input.channels, texts);
  fields.dailyCap =
    Number.isSafeInteger(input.dailyCap) &&
    input.dailyCap >= 1 &&
    input.dailyCap <= LIMITS.dailyCap
      ? undefined
      : fillText(texts.validation.invalidCap, { max: LIMITS.dailyCap });
  fields.sendAfter =
    blank(input.sendAfter) || isTimeOfDay(input.sendAfter as string)
      ? undefined
      : texts.validation.invalidTime;
  fields.orderBy =
    input.orderBy === undefined
      ? undefined
      : choice(input.orderBy, CAMPAIGN_ORDERS, texts);
  fields.sameAddressSameDay =
    input.sameAddressSameDay === undefined ||
    typeof input.sameAddressSameDay === "boolean"
      ? undefined
      : texts.validation.invalidChoice;
  fields.data =
    input.data === undefined || isPlainObject(input.data)
      ? undefined
      : texts.validation.notAnObject;
  fields.note = optionalText(input.note, LIMITS.note, texts);
  return fields;
};

/** Checks an interaction. */
const validateInteractionInput = (
  input: InteractionInput,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  reference(
    fields,
    "partyType",
    "partyId",
    input.partyType,
    input.partyId,
    texts,
    true
  );
  reference(
    fields,
    "subjectType",
    "subjectId",
    input.subjectType,
    input.subjectId,
    texts
  );
  fields.channel = choice(input.channel, INTERACTION_CHANNELS, texts);
  fields.direction = choice(input.direction, DIRECTIONS, texts);
  fields.summary = requiredText(input.summary, LIMITS.note, texts);
  fields.occurredAt =
    input.occurredAt === undefined || isInstant(input.occurredAt)
      ? undefined
      : texts.validation.invalidInstant;
  return fields;
};

const score = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined =>
  Number.isSafeInteger(value) &&
  (value as number) >= SCORE_RANGE.min &&
  (value as number) <= SCORE_RANGE.max
    ? undefined
    : fillText(texts.validation.invalidScore, SCORE_RANGE);

const optionalChannel = (
  value: unknown,
  texts: CommunicationTexts
): string | undefined =>
  value === undefined || value === null
    ? undefined
    : choice(value, INTERACTION_CHANNELS, texts);

/** Checks a satisfaction score. */
const validateSatisfactionInput = (
  input: SatisfactionInput,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  reference(
    fields,
    "subjectType",
    "subjectId",
    input.subjectType,
    input.subjectId,
    texts,
    true
  );
  reference(
    fields,
    "partyType",
    "partyId",
    input.partyType,
    input.partyId,
    texts
  );
  fields.score = score(input.score, texts);
  fields.note = optionalText(input.note, LIMITS.note, texts);
  fields.channel = optionalChannel(input.channel, texts);
  fields.recordedAt =
    input.recordedAt === undefined || isInstant(input.recordedAt)
      ? undefined
      : texts.validation.invalidInstant;
  return fields;
};

/** Checks a change of a satisfaction score. */
const validateSatisfactionPatch = (
  patch: SatisfactionPatch,
  texts: CommunicationTexts
): FieldErrors => ({
  score: patch.score === undefined ? undefined : score(patch.score, texts),
  note: optionalText(patch.note, LIMITS.note, texts),
  channel: optionalChannel(patch.channel, texts),
});

/** Whether a user's pattern is a regular expression this engine reads. */
const patternProblem = (pattern: string): boolean => {
  try {
    new RegExp(pattern, "iu");
    return false;
  } catch {
    return true;
  }
};

/** Checks an extraction rule. */
const validateExtractRuleInput = (
  input: ExtractRuleInput,
  texts: CommunicationTexts
): FieldErrors => {
  const fields: FieldErrors = {};
  fields.name = requiredText(input.name, LIMITS.name, texts);
  fields.field =
    isText(input.field) &&
    input.field.length <= LIMITS.code &&
    FIELD.test(input.field)
      ? undefined
      : blank(input.field)
        ? texts.validation.required
        : fillText(texts.validation.invalidCode, { max: LIMITS.code });
  fields.kind = choice(input.kind, EXTRACT_KINDS, texts);
  if (input.kind === "pattern") {
    if (blank(input.pattern)) fields.pattern = texts.validation.patternRequired;
    else if (!isText(input.pattern) || input.pattern.length > LIMITS.pattern)
      fields.pattern = fillText(texts.validation.tooLong, {
        max: LIMITS.pattern,
      });
    else if (patternProblem(input.pattern))
      fields.pattern = texts.validation.invalidPattern;
    else if (riskyPattern(input.pattern))
      fields.pattern = texts.validation.riskyPattern;
  }
  if (input.kind === "keyword") {
    const keywords = input.keywords ?? [];
    if (!Array.isArray(keywords) || keywords.length === 0)
      fields.keywords = texts.validation.keywordsRequired;
    else if (keywords.length > LIMITS.keywords)
      fields.keywords = fillText(texts.validation.tooMany, {
        max: LIMITS.keywords,
      });
    else if (keywords.some((word) => requiredText(word, LIMITS.name, texts)))
      fields.keywords = texts.validation.keywordsRequired;
  }
  fields.value = optionalText(input.value, LIMITS.name, texts);
  fields.priority =
    input.priority === undefined ||
    (Number.isSafeInteger(input.priority) && Math.abs(input.priority) <= 1000)
      ? undefined
      : texts.validation.invalidPriority;
  return fields;
};

export {
  recordType,
  validateAudienceInput,
  validateCampaignInput,
  validateExtractRuleInput,
  validateInteractionInput,
  validateSatisfactionInput,
  validateSatisfactionPatch,
  validateTemplateInput,
  validateTriggerInput,
};
