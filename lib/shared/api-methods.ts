import {
  createServiceClient,
  createServiceDispatcher,
} from "@handijitcom/data";
import type { ServiceDispatcher, ServiceInvoke } from "@handijitcom/data";

import type {
  CommunicationApi,
  CommunicationClient,
  CommunicationMethod,
} from "../types/api";
import { reviveCommunicationError } from "./errors";

/**
 * Every method of `CommunicationApi`, for the data process's bridge (`@handijitcom/data`'s service
 * client and dispatcher). Reads first, then writes; `COMMUNICATION_WRITE_METHODS` names the writes,
 * which a read-only (expired) program refuses.
 */
const COMMUNICATION_API_METHODS: readonly CommunicationMethod[] = [
  "getTemplate",
  "listTemplates",
  "previewTemplate",
  "templateSubjects",
  "getTrigger",
  "listTriggers",
  "getAudience",
  "listAudiences",
  "audienceMembers",
  "getCampaign",
  "listCampaigns",
  "campaignRecipients",
  "campaignPlan",
  "getMessage",
  "listOutbox",
  "listInteractions",
  "timeline",
  "satisfactionFor",
  "satisfactionSummary",
  "listExtractRules",
  "extract",
  "saveTemplate",
  "removeTemplate",
  "saveTrigger",
  "removeTrigger",
  "fire",
  "saveAudience",
  "removeAudience",
  "saveCampaign",
  "startCampaign",
  "pauseCampaign",
  "resumeCampaign",
  "cancelCampaign",
  "adoptCampaign",
  "runCampaigns",
  "send",
  "cancelMessage",
  "dispatchOutbox",
  "recordInteraction",
  "voidInteraction",
  "recordSatisfaction",
  "updateSatisfaction",
  "saveExtractRule",
  "removeExtractRule",
];

/** The methods that write. */
const COMMUNICATION_WRITE_METHODS: readonly CommunicationMethod[] =
  COMMUNICATION_API_METHODS.slice(
    COMMUNICATION_API_METHODS.indexOf("saveTemplate")
  );

/** The error revivers of the module's client: an `CommunicationError` comes back as one. */
const COMMUNICATION_ERROR_REVIVERS = {
  CommunicationError: reviveCommunicationError,
} as const;

/**
 * The renderer's half of the bridge: `CommunicationClient` over the program's `invoke` (one IPC
 * channel that carries the method's name and arguments). A refusal comes back as an
 * `CommunicationError` with its code and fields; a stale version as data's `DataError`
 * (`VERSION_CONFLICT`).
 */
const createCommunicationClient = (
  invoke: ServiceInvoke
): CommunicationClient =>
  createServiceClient<CommunicationApi, CommunicationMethod>({
    methods: COMMUNICATION_API_METHODS,
    invoke,
    errors: COMMUNICATION_ERROR_REVIVERS,
  });

/**
 * The data process's half: answers an `CommunicationClient`'s calls with the service, refuses the
 * writes while `readOnly()` is true (a trial or a subscription that ended), and sends every
 * refusal as plain data so its code and fields cross the process.
 */
const createCommunicationDispatcher = (
  service: CommunicationApi,
  { readOnly }: { readOnly?: () => boolean } = {}
): ServiceDispatcher =>
  createServiceDispatcher<CommunicationApi, CommunicationMethod, undefined>({
    methods: COMMUNICATION_API_METHODS,
    service,
    writes: COMMUNICATION_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

export {
  createCommunicationClient,
  createCommunicationDispatcher,
  COMMUNICATION_API_METHODS,
  COMMUNICATION_ERROR_REVIVERS,
  COMMUNICATION_WRITE_METHODS,
};
