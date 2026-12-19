import type { ServiceClient } from "@handijitcom/data";

import type { RenderedMessage } from "../shared/render";
import type {
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  TemplateId,
  TriggerId,
} from "./ids";
import type {
  ExtractResult,
  ExtractRule,
  ExtractRuleInput,
  Interaction,
  InteractionInput,
  InteractionQuery,
  RecipientInput,
  Satisfaction,
  SatisfactionInput,
  SatisfactionPatch,
  SatisfactionQuery,
  SatisfactionSummary,
  Template,
  TemplateInput,
  TemplateQuery,
  TemplateSubjectInfo,
  TimelineEntry,
  TimelineQuery,
  Trigger,
  TriggerInput,
  TriggerMatchInput,
} from "./model";

/** What `matchTriggers` found. */
type TriggerMatch = {
  /** The active triggers of the event whose status, stage and condition matched. */
  matched: Trigger[];
  /** Triggers whose condition could not be evaluated (a value missing), in the user's words. */
  problems: {
    triggerId: TriggerId;
    message: string;
  }[];
};
/**
 * The module's service as a screen calls it: every method takes and returns plain data, so the
 * data process's bridge (`createCommunicationClient`, `createCommunicationDispatcher`) carries it. The
 * SQLite service (`createCommunicationService`) is this.
 */
type CommunicationApi = {
  /**
   * Adds a template, or changes one (`id` with `version`). A change that would leave a live
   * trigger of the code without an active template for someone on its channels (turning it off,
   * or moving it to another code, channel or language) is refused
   * (`templateInUse`), as is moving the code's last template to another code. A template of a
   * subject (`subjectType`, one of the service's `subjects`) that reads a variable the subject
   * does not declare (outside `recipient`) is refused under the part that reads it.
   */
  saveTemplate: (input: TemplateInput) => Template;
  getTemplate: (id: TemplateId) => Template;
  listTemplates: (query?: TemplateQuery) => {
    rows: Template[];
    total: number;
  };
  /**
   * Soft-deletes a template. The code's last template, or one without which a live trigger of
   * the code would have no active template for someone on its channels, is refused
   * (`templateInUse`).
   */
  removeTemplate: (id: TemplateId, version: number) => void;
  /**
   * Renders a saved template with the data and the recipient given: the ready text the user
   * copies or prints, and the editor's preview. A template of a subject is rendered with the
   * samples of the subject's variables, under the data given.
   */
  previewTemplate: (
    id: TemplateId,
    data?: Readonly<Record<string, unknown>>,
    recipient?: RecipientInput
  ) => RenderedMessage;
  /**
   * The subjects the program declared (`subjects`), in Turkish label order (one label in the
   * program's order), each with the
   * variables its templates may read: the editor's list of variables for a subject's template
   * (a match's, a shift's, a meeting's invitation).
   */
  templateSubjects: () => TemplateSubjectInfo[];
  saveTrigger: (input: TriggerInput) => Trigger;
  getTrigger: (id: TriggerId) => Trigger;
  listTriggers: (query?: {
    event?: string;
    active?: boolean | "all";
    query?: string;
  }) => Trigger[];
  removeTrigger: (id: TriggerId, version: number) => void;
  /**
   * A program reports an event (a work order moved to `ready`): the active triggers of the
   * event whose status, stage and condition match, for the program to act on (a task to tell
   * the customer). Reads only; an event the service does not know is a `TypeError`.
   */
  matchTriggers: (input: TriggerMatchInput) => TriggerMatch;
  recordInteraction: (input: InteractionInput) => Interaction;
  /** Takes an interaction back with a correction row (the ledger never changes a row). */
  voidInteraction: (id: InteractionId, reason: string) => Interaction;
  listInteractions: (query?: InteractionQuery) => {
    rows: Interaction[];
    total: number;
  };
  /** A person's card, newest first: the interactions and the satisfaction scores. */
  timeline: (query: TimelineQuery) => TimelineEntry[];
  /** Records a record's score; a low one opens a task through the tasks port. */
  recordSatisfaction: (input: SatisfactionInput) => Satisfaction;
  updateSatisfaction: (
    id: SatisfactionId,
    version: number,
    patch: SatisfactionPatch
  ) => Satisfaction;
  /** The score of a record, or null. */
  satisfactionFor: (
    subjectType: string,
    subjectId: string
  ) => Satisfaction | null;
  satisfactionSummary: (query?: SatisfactionQuery) => SatisfactionSummary;
  saveExtractRule: (input: ExtractRuleInput) => ExtractRule;
  listExtractRules: (query?: { active?: boolean | "all" }) => ExtractRule[];
  removeExtractRule: (id: ExtractRuleId, version: number) => void;
  /** Reads a pasted text with the active rules and the built-in ones (see `extractRequest`). */
  extract: (text: string) => ExtractResult;
};
/** A method of `CommunicationApi`. */
type CommunicationMethod = keyof CommunicationApi;
/** The API as a renderer sees it: every call crosses a process, so every call is async. */
type CommunicationClient = ServiceClient<CommunicationApi>;

export type {
  CommunicationApi,
  CommunicationClient,
  CommunicationMethod,
  TriggerMatch,
};
