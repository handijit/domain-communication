// The pure entry: the module's vocabularies, texts and errors, the checks of every input, the
// template rendering on `@handijitcom/doc-template`, the trigger conditions on
// `@handijitcom/formula`, request extraction with `@handijitcom/tr`'s phone, plate and date
// rules, the satisfaction count with `@handijitcom/decimal`'s rounding and the API's bridge. It
// loads in Electron's main process, the data process, a renderer and Node alike.
import {
  COMMUNICATION_API_METHODS,
  COMMUNICATION_ERROR_REVIVERS,
  COMMUNICATION_WRITE_METHODS,
  createCommunicationClient,
  createCommunicationDispatcher,
} from "./shared/api-methods";
import {
  CHANNELS,
  COMMUNICATION_RECORD_TYPES,
  DEFAULT_LOW_SCORE,
  DEFAULT_PAGE,
  DIRECTIONS,
  EXTRACT_KINDS,
  INTERACTION_CHANNELS,
  LIMITS,
  PARTY_CONTACT,
  SCORE_RANGE,
  TEMPLATE_SYNTAXES,
} from "./shared/constants";
import {
  CommunicationError,
  communicationError,
  hasErrors,
  isCommunicationError,
  REFUSAL_CODES,
  reviveCommunicationError,
  toFieldIssues,
} from "./shared/errors";
import { DEFAULT_EXTRACT_RULES, extractRequest } from "./shared/extract";
import {
  compileParts,
  fieldsOfParts,
  renderParts,
  templateData,
} from "./shared/render";
import {
  addressOf,
  isLowScore,
  isPartyContact,
  reachableChannels,
  resolveRecipient,
  summarizeScores,
} from "./shared/rules";
import { COMMUNICATION_TEXTS } from "./shared/texts";
import {
  recordType,
  validateExtractRuleInput,
  validateInteractionInput,
  validateSatisfactionInput,
  validateSatisfactionPatch,
  validateTemplateInput,
  validateTriggerInput,
} from "./shared/validation";

export {
  addressOf,
  CHANNELS,
  COMMUNICATION_API_METHODS,
  COMMUNICATION_ERROR_REVIVERS,
  COMMUNICATION_RECORD_TYPES,
  COMMUNICATION_TEXTS,
  COMMUNICATION_WRITE_METHODS,
  CommunicationError,
  communicationError,
  compileParts,
  createCommunicationClient,
  createCommunicationDispatcher,
  DEFAULT_EXTRACT_RULES,
  DEFAULT_LOW_SCORE,
  DEFAULT_PAGE,
  DIRECTIONS,
  EXTRACT_KINDS,
  extractRequest,
  fieldsOfParts,
  hasErrors,
  INTERACTION_CHANNELS,
  isCommunicationError,
  isLowScore,
  isPartyContact,
  LIMITS,
  PARTY_CONTACT,
  reachableChannels,
  recordType,
  REFUSAL_CODES,
  renderParts,
  resolveRecipient,
  reviveCommunicationError,
  SCORE_RANGE,
  summarizeScores,
  TEMPLATE_SYNTAXES,
  templateData,
  toFieldIssues,
  validateExtractRuleInput,
  validateInteractionInput,
  validateSatisfactionInput,
  validateSatisfactionPatch,
  validateTemplateInput,
  validateTriggerInput,
};
export type {
  CommunicationErrorCode,
  CommunicationRefusal,
  FieldErrors,
} from "./shared/errors";
export type {
  CompiledParts,
  RenderedMessage,
  TemplateParts,
} from "./shared/render";
export type {
  CommunicationTextOverrides,
  CommunicationTexts,
} from "./shared/texts";
export type {
  CommunicationApi,
  CommunicationClient,
  CommunicationMethod,
  TriggerMatch,
} from "./types/api";
export type {
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  TemplateId,
  TriggerId,
} from "./types/ids";
export type {
  Channel,
  CommunicationEvent,
  Direction,
  EventDefinition,
  ExtractKind,
  ExtractResult,
  ExtractRule,
  ExtractRuleInput,
  ExtractRuleSpec,
  ExtractedValue,
  Interaction,
  InteractionChannel,
  InteractionInput,
  InteractionQuery,
  PartyRef,
  Recipient,
  RecipientInput,
  RecordMeta,
  Satisfaction,
  SatisfactionInput,
  SatisfactionPatch,
  SatisfactionQuery,
  SatisfactionSummary,
  TaskPort,
  TaskRef,
  TaskRequest,
  Template,
  TemplateInput,
  TemplateQuery,
  TemplateSubject,
  TemplateSubjectInfo,
  TemplateSyntax,
  TemplateVariable,
  TimelineEntry,
  TimelineQuery,
  Trigger,
  TriggerInput,
  TriggerMatchInput,
} from "./types/model";
