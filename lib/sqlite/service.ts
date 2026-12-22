import type { DataContext } from "@handijitcom/data/sqlite";

import { createContext } from "./context";
import type { CommunicationServiceOptions } from "./context";
import { createRecords } from "./records";
import type { RecordsApi } from "./records";
import { createTemplates } from "./templates";
import type { TemplateApi } from "./templates";
import { createTriggers } from "./triggers";
import type { TriggerApi } from "./triggers";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/**
 * The messaging business layer over the host's data context, where the database is (the data
 * process): templates (ready texts the user copies or prints), triggers, interactions,
 * satisfaction and request extraction. Every write runs in the context's transaction.
 */
type CommunicationService = TemplateApi & TriggerApi & RecordsApi;

/** Makes the service (see `CommunicationServiceOptions` for the ports the engine binds). */
const createCommunicationService = (
  data: DataContext,
  options: CommunicationServiceOptions = {}
): CommunicationService & SubjectMover => {
  const context = createContext(data, options);
  return {
    ...createSubjectMover(data),
    ...createTemplates(context),
    ...createTriggers(context),
    ...createRecords(context),
  };
};

export { createCommunicationService };
export type { CommunicationService };
