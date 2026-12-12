import { fillText } from "@handijitcom/app-kit";
import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  JsonValue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { CommunicationTexts } from "./texts";

/** The data contract's refusal codes the module answers with (ORTAK §10). */
type CommunicationErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "BLOCKED"
  | "LIMIT_REACHED";

/** The refusal behind a `CommunicationError`, in its `details.reason`: a key of `COMMUNICATION_TEXTS.errors`. */
type CommunicationRefusal = keyof CommunicationTexts["errors"];

/** The field errors of a form: field name to the sentence shown under it. */
type FieldErrors = Partial<Record<string, string>>;

/**
 * A refusal of the module a program can show: `message` is a sentence for the user (Turkish by
 * default, from the program's texts), `code` is the data contract's refusal code (ORTAK §10),
 * `details.reason` names the refusal (`CommunicationRefusal`) and `fields` the inputs to correct.
 * `@handijitcom/data`'s `ServiceError`, so the data process's bridge carries it to a screen with
 * its class, code, fields and details. A programmer's mistake is a `TypeError` instead.
 */
class CommunicationError extends ServiceError<CommunicationErrorCode> {
  constructor(
    message: string,
    code: CommunicationErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "CommunicationError";
  }
}

/** The code each refusal carries (ORTAK §10). */
const REFUSAL_CODES: Readonly<
  Record<CommunicationRefusal, CommunicationErrorCode>
> = Object.freeze({
  invalidInput: "INVALID",
  templateNotFound: "NOT_FOUND",
  triggerNotFound: "NOT_FOUND",
  audienceNotFound: "NOT_FOUND",
  campaignNotFound: "NOT_FOUND",
  interactionNotFound: "NOT_FOUND",
  satisfactionNotFound: "NOT_FOUND",
  extractRuleNotFound: "NOT_FOUND",
  messageNotFound: "NOT_FOUND",
  duplicateTemplate: "CONFLICT",
  templateInUse: "CONFLICT",
  unknownEvent: "INVALID",
  unknownSource: "INVALID",
  noContacts: "BLOCKED",
  audienceTooLarge: "LIMIT_REACHED",
  audienceEmpty: "BLOCKED",
  audienceInUse: "CONFLICT",
  campaignNotDraft: "WRONG_STATUS",
  campaignState: "WRONG_STATUS",
  campaignNotOwner: "BLOCKED",
  campaignAdoptUnsupported: "BLOCKED",
  campaignNotAdoptable: "BLOCKED",
  campaignPreviousNodeLive: "BLOCKED",
  campaignAdoptTooEarly: "BLOCKED",
  senderMissing: "BLOCKED",
  templateMissing: "BLOCKED",
  alreadyRated: "CONFLICT",
  alreadyVoided: "WRONG_STATUS",
  messageNotQueued: "WRONG_STATUS",
  messageNotOwner: "BLOCKED",
});

/** True for a `CommunicationError`, also one from another copy of this package or another process. */
const isCommunicationError = (value: unknown): value is CommunicationError =>
  isServiceError(value, "CommunicationError");

/** Whether a form has any field error. */
const hasErrors = (fields: FieldErrors): boolean =>
  Object.values(fields).some((message) => message !== undefined);

/** A form's field errors as the issues a `ServiceError` carries, in the form's order. */
const toFieldIssues = (fields: FieldErrors): FieldIssue[] =>
  Object.entries(fields).flatMap(([field, message]) =>
    message === undefined ? [] : [{ field, message }]
  );

/**
 * The `CommunicationError` of a refusal: its sentence from `texts` (the values filled in), its
 * code (`REFUSAL_CODES`), the field errors given and `details` with `reason` beside the ones given.
 */
const communicationError = (
  texts: CommunicationTexts,
  reason: CommunicationRefusal,
  values: Readonly<Record<string, string | number>> = {},
  fields: FieldErrors = {},
  details: Readonly<Record<string, JsonValue>> = {}
): CommunicationError =>
  new CommunicationError(
    fillText(texts.errors[reason], values),
    REFUSAL_CODES[reason],
    { fields: toFieldIssues(fields), details: { ...details, reason } }
  );

/** A `CommunicationError` rebuilt from a failure that crossed a process (data's service client). */
const reviveCommunicationError = (
  failure: ServiceFailure
): CommunicationError =>
  new CommunicationError(
    failure.message,
    failure.code as CommunicationErrorCode,
    { fields: failure.fields, details: failure.details }
  );

export {
  CommunicationError,
  communicationError,
  hasErrors,
  isCommunicationError,
  REFUSAL_CODES,
  reviveCommunicationError,
  toFieldIssues,
};
export type { CommunicationErrorCode, CommunicationRefusal, FieldErrors };
