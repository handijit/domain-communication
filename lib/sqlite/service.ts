import type { DataContext } from "@handijitcom/data/sqlite";

import { createAudiences } from "./audiences";
import type { AudienceApi } from "./audiences";
import { createCampaigns } from "./campaigns";
import type { CampaignApi } from "./campaigns";
import { createContext } from "./context";
import type { CommunicationServiceOptions } from "./context";
import { createRecords } from "./records";
import type { RecordsApi } from "./records";
import { createSending } from "./sending";
import type { SendingApi } from "./sending";
import { createTemplates } from "./templates";
import type { TemplateApi } from "./templates";
import { createTriggers } from "./triggers";
import type { TriggerApi } from "./triggers";

/**
 * The messaging business layer over the host's data context, where the database is (the data
 * process): templates, triggers, broadcast lists, campaigns, sends, interactions, satisfaction
 * and request extraction, and the outbox the message add-on's sender empties. Every write runs
 * in the context's transaction; a message is written to the outbox in the same transaction as
 * the work that sends it.
 */
type CommunicationService = TemplateApi &
  TriggerApi &
  AudienceApi &
  CampaignApi &
  SendingApi &
  RecordsApi;

/** Makes the service (see `CommunicationServiceOptions` for the ports the engine binds). */
const createCommunicationService = (
  data: DataContext,
  options: CommunicationServiceOptions = {}
): CommunicationService => {
  const context = createContext(data, options);
  const { variant, ...templates } = createTemplates(context);
  const { deliver, ...sending } = createSending(context, variant);
  const { resolve, ...audiences } = createAudiences(context);
  return {
    ...templates,
    ...createTriggers(context, deliver),
    ...audiences,
    ...createCampaigns(context, resolve, audiences.getAudience, deliver),
    ...sending,
    ...createRecords(context),
  };
};

export { createCommunicationService };
export type { CommunicationService };
