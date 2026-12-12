import type { ServiceClient } from "@handijitcom/data";

import type { RenderedMessage } from "../shared/render";
import type {
  AudienceId,
  CampaignId,
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  SendId,
  TemplateId,
  TriggerId,
} from "./ids";
import type {
  Audience,
  AudienceInput,
  Campaign,
  CampaignInput,
  CampaignPlanDay,
  CampaignRecipient,
  CampaignRunResult,
  CampaignStatus,
  Channel,
  DispatchResult,
  ExtractResult,
  ExtractRule,
  ExtractRuleInput,
  FireInput,
  Interaction,
  InteractionInput,
  InteractionQuery,
  OutboxPage,
  OutboxQuery,
  Recipient,
  RecipientInput,
  RecipientStatus,
  RecipientType,
  Satisfaction,
  SatisfactionInput,
  SatisfactionPatch,
  SatisfactionQuery,
  SatisfactionSummary,
  SendInput,
  SendOutcome,
  SendRecord,
  Template,
  TemplateInput,
  TemplateQuery,
  TemplateSubjectInfo,
  TimelineEntry,
  TimelineQuery,
  Trigger,
  TriggerInput,
} from "./model";

type FireResult = {
  /** The triggers whose event, status and condition matched. */
  matched: TriggerId[];
  /** Each matched trigger's outcome for each recipient. */
  outcomes: {
    triggerId: TriggerId;
    outcome: SendOutcome;
  }[];
  /** Triggers whose condition could not be evaluated (a value missing), in the user's words. */
  problems: {
    triggerId: TriggerId;
    message: string;
  }[];
};
/**
 * The message the outbound port of `@handijitcom/domain-reminder` hands over (its
 * `OutboundMessage`, structurally): a message composed elsewhere.
 */
type OutboundMessage = {
  channel: Channel;
  to: string;
  recipientType?: RecipientType;
  partyType?: string;
  partyId?: string;
  subject?: string;
  text: string;
  template?: {
    name: string;
    language: string;
    body?: readonly string[] | Readonly<Record<string, string>>;
    headerText?: string;
  };
  commercial?: boolean;
  validUntil?: string;
  sourceType?: string;
  sourceId?: string;
  idempotencyKey: string;
};
/** What the outbound port answers (its `OutboundResult`). */
type OutboundResult = {
  status: "queued" | "sent" | "skipped";
  reason?: string;
};
/**
 * The module's service as a screen calls it: every method takes and returns plain data, so the
 * data process's bridge (`createCommunicationClient`, `createCommunicationDispatcher`) carries it. The
 * SQLite service (`createCommunicationService`) is this and the outbound port (`outbound`).
 */
type CommunicationApi = {
  /**
   * Adds a template, or changes one (`id` with `version`). A change that would leave someone a
   * live trigger or an unfinished campaign of the code reaches today without an active template
   * (turning it off, or moving it to another code, channel or language) is refused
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
   * Soft-deletes a template. The code's last template, or one without which someone a live
   * trigger or an unfinished campaign of the code reaches today would have no active template,
   * is refused (`templateInUse`).
   */
  removeTemplate: (id: TemplateId, version: number) => void;
  /**
   * Renders a saved template with sample data, for the editor's preview. A template of a
   * subject is rendered with the samples of the subject's variables, under the data given.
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
   * A program reports an event (a work order moved to `ready`): every active trigger of the
   * event whose status, stage and condition match sends its message to each recipient, in the same
   * transaction. The same `eventKey` again sends nothing new. A template that cannot be written
   * with the event's data is that recipient's outcome (`render-error`), not a throw: the other
   * triggers and recipients get theirs.
   */
  fire: (input: FireInput) => FireResult;
  saveAudience: (input: AudienceInput) => Audience;
  getAudience: (id: AudienceId) => Audience;
  listAudiences: (query?: { query?: string }) => Audience[];
  /** Soft-deletes a list; one an unfinished campaign uses is refused. */
  removeAudience: (id: AudienceId, version: number) => void;
  /** The people a list selects today, in Turkish name order (at most `limit` returned). */
  audienceMembers: (
    id: AudienceId,
    query?: {
      limit?: number;
    }
  ) => {
    rows: Recipient[];
    total: number;
  };
  /** Adds a draft campaign, or changes a draft (`id` with `version`). */
  saveCampaign: (input: CampaignInput) => Campaign;
  getCampaign: (id: CampaignId) => Campaign;
  listCampaigns: (query?: { status?: CampaignStatus }) => Campaign[];
  /**
   * Freezes the list's members in the campaign's order (`orderBy`: Turkish name order, or by
   * region, then address, then name; with `sameAddressSameDay` the people of one address one
   * after another) and starts sending: from
   * now on `runCampaigns` sends a capacity's worth a day. This installation sends it. Refused
   * while a commercial template lacks the sender's line (`senderMissing`) or while someone on
   * the list is reachable on its channels without an active template of its message there, in
   * their language or `tr` (`templateMissing`).
   */
  startCampaign: (id: CampaignId, version: number) => Campaign;
  pauseCampaign: (id: CampaignId, version: number) => Campaign;
  /**
   * Sends a paused campaign again; refused as `startCampaign` is, for the recipients still
   * waiting (`senderMissing`, `templateMissing`).
   */
  resumeCampaign: (id: CampaignId, version: number) => Campaign;
  /** Stops a campaign for good; recipients still waiting stay `pending` and never go. */
  cancelCampaign: (id: CampaignId, version: number) => Campaign;
  /**
   * Takes over a campaign of the node this file replaced (a paired file restored from a backup
   * has a new node id, data contract §12.3): the campaign and its waiting recipients become
   * this installation's, and a running one is paused so someone checks who is still waiting
   * before resuming or cancelling it. Only on a file renewed by a restore (`origin: "restored"`;
   * a branch copy's original goes on running), only for its previous node's campaigns (any other
   * owner may still be sending it: `campaignNotAdoptable`), only when the user confirmed that
   * the installation the backup came from no longer runs (`previousNodeRetired`, else
   * `campaignPreviousNodeLive`) and
   * only after the peer's full image has been applied (`campaignAdoptTooEarly`): before it,
   * recipients sent after the backup look waiting and opt-outs given since are missing, so a
   * resume would send again or to someone who refused. The host tells all of it through the
   * `renewal` option; a program that leaves it out adopts nothing (`campaignAdoptUnsupported`).
   * Even then, a message the old node sent but never synced before it was lost
   * cannot be known: the screen says so before a resume. A campaign already this installation's
   * (or an ownerless draft) is answered as it is; a finished or cancelled one is refused
   * (`campaignState`).
   */
  adoptCampaign: (id: CampaignId, version: number) => Campaign;
  /**
   * Sends what is due of every running campaign this installation started: up to the day's
   * capacity (the company's day), not before `sendAfter`, on business days only when asked. With
   * `sameAddressSameDay` an address whose waiting people do not fit in what is left of the day
   * waits for the next day (one larger than a day's capacity goes on as it fits). A
   * recipient left out (no address, missing fields of their own) does not use the capacity. A
   * gap of the company's (`HOLD_REASONS`: no sender's line, no active template of the message
   * on a channel the next recipient is reachable on, as a change brought by sync can leave it, a
   * field the campaign's own data lacks, or a template that cannot be written with the data)
   * holds the campaign at that recipient, who waits with the rest (`held`, with the reason in
   * `problems`) until it is filled; the other campaigns of the run go on. Called by the
   * program's scheduler (app-kit) and at start-up; running it again the same day sends only
   * what the capacity still allows.
   */
  runCampaigns: () => CampaignRunResult;
  campaignRecipients: (
    id: CampaignId,
    query?: {
      status?: RecipientStatus;
      offset?: number;
      limit?: number;
    }
  ) => {
    rows: CampaignRecipient[];
    total: number;
  };
  /**
   * The days the remaining recipients go on, from today; with `sameAddressSameDay`, an address's
   * people on one day as `runCampaigns` sends them.
   */
  campaignPlan: (id: CampaignId) => CampaignPlanDay[];
  /**
   * Sends a template to recipients now (a person's card, a rule's message). A recipient the
   * template cannot be written for is an outcome (`render-error`); the others get theirs.
   */
  send: (input: SendInput) => SendOutcome[];
  /** A message of the outbox with what sent it; `NOT_FOUND` without one. */
  getMessage: (id: SendId) => SendRecord;
  /**
   * The outbox, newest first, with whether the message add-on is attached: without it every
   * message waits `queued` and `notice` says the add-on is not active.
   */
  listOutbox: (query?: OutboxQuery) => OutboxPage;
  /** Cancels a queued message of this installation (`WRONG_STATUS` once it went, failed or expired). */
  cancelMessage: (id: SendId, version: number) => SendRecord;
  /**
   * Hands this installation's queued messages to the message add-on's sender, oldest first (at
   * most `limit`, default 100): an expired one is marked `expired`, a commercial one whose
   * consent was withdrawn `no_consent`, and each one the sender answers `sent` or `failed`.
   * Without a sender nothing is tried and nothing is refused: every message stays queued and the
   * answer carries the sentence a screen shows. Called by the program's scheduler.
   */
  dispatchOutbox: (options?: { limit?: number }) => Promise<DispatchResult>;
  recordInteraction: (input: InteractionInput) => Interaction;
  /** Takes an interaction back with a correction row (the ledger never changes a row). */
  voidInteraction: (id: InteractionId, reason: string) => Interaction;
  listInteractions: (query?: InteractionQuery) => {
    rows: Interaction[];
    total: number;
  };
  /**
   * A person's card, newest first: the messages of the outbox (with what sent them), the
   * interactions and the satisfaction scores.
   */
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
  FireResult,
  OutboundMessage,
  OutboundResult,
};
