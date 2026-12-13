// The SQLite entry: the module's table declarations and migration (a step of the host's chain,
// on @handijitcom/data's module migration) and the service over the host's data context, with
// domain-party's contacts, the program's tasks, the consent register and the message add-on's
// sender as its optional ports. It imports no Node module: the connection comes with the data
// context.
import {
  COMMUNICATION_MODULE,
  COMMUNICATION_SCHEMA_SQL,
  COMMUNICATION_SCHEMA_STEPS,
  COMMUNICATION_SCHEMA_VERSION,
  communicationSchemaVersion,
  migrateCommunicationSchema,
} from "./sqlite/schema";
import { createCommunicationService } from "./sqlite/service";
import { COMMUNICATION_TABLES } from "./sqlite/tables";

export {
  COMMUNICATION_MODULE,
  COMMUNICATION_SCHEMA_SQL,
  COMMUNICATION_SCHEMA_STEPS,
  COMMUNICATION_SCHEMA_VERSION,
  COMMUNICATION_TABLES,
  communicationSchemaVersion,
  createCommunicationService,
  migrateCommunicationSchema,
};
export type { AudienceApi } from "./sqlite/audiences";
export type { CampaignApi } from "./sqlite/campaigns";
export type {
  CommunicationContactPort,
  CommunicationNodeRenewal,
  CommunicationServiceOptions,
} from "./sqlite/context";
export type { RecordsApi } from "./sqlite/records";
export type { MigrateCommunicationOptions } from "./sqlite/schema";
export type { CommunicationService } from "./sqlite/service";
export type { SendingApi } from "./sqlite/sending";
export type { TemplateApi } from "./sqlite/templates";
export type { TriggerApi } from "./sqlite/triggers";
