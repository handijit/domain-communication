import type { Id } from "@handijitcom/data";

// The ids of the module's records: UUIDv7 text (data contract §2.3), branded with the record
// type (`<short name>.<entity>`, catalog §2.6) so one cannot be passed for another.

/** A message template (`communication_template`). */
type TemplateId = Id<"communication.template">;
/** A status or event trigger (`communication_trigger`). */
type TriggerId = Id<"communication.trigger">;
/** A call, visit, note or message recorded on a person's card (`communication_interaction`). */
type InteractionId = Id<"communication.interaction">;
/** A satisfaction score of a record (`communication_satisfaction`). */
type SatisfactionId = Id<"communication.satisfaction">;
/** A request extraction rule (`communication_extract_rule`). */
type ExtractRuleId = Id<"communication.extract_rule">;

export type {
  ExtractRuleId,
  InteractionId,
  SatisfactionId,
  TemplateId,
  TriggerId,
};
