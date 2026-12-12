import { fillText, messageOf } from "@handijitcom/app-kit";
import { validateTriggerInput } from "@handijitcom/domain-communication";
import type {
  EventDefinition,
  FireInput,
  FireResult,
  CommunicationApi,
  SendOutcome,
  Trigger,
  TriggerId,
  TriggerInput,
} from "@handijitcom/domain-communication";
import { compileFormula, evaluateFormula } from "@handijitcom/formula";
import type { FormulaIssue } from "@handijitcom/formula";
import type { SqlValue } from "@handijitcom/data/sqlite";

import type { Context } from "./context";
import type { TriggerRow } from "./rows";
import { toTrigger } from "./rows";
import type { Delivery } from "./sending";

const SELECT = "SELECT * FROM communication_trigger";

type TriggerApi = Pick<
  CommunicationApi,
  "saveTrigger" | "getTrigger" | "listTriggers" | "removeTrigger" | "fire"
>;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

const createTriggers = (
  context: Context,
  deliver: (delivery: Delivery) => SendOutcome
): TriggerApi => {
  const { tx, stores, fail, invalid, texts, events } = context;

  const read = (id: string): Trigger => {
    const row = context.get<TriggerRow>(
      `${SELECT} WHERE id = ? AND deleted_at IS NULL`,
      id
    );
    return row === undefined ? fail("triggerNotFound") : toTrigger(row);
  };

  const saveTrigger = (input: TriggerInput): Trigger =>
    tx(() => {
      invalid(validateTriggerInput(input, events, texts));
      const values = {
        name: input.name.trim(),
        event: input.event,
        status: clean(input.status),
        stage: clean(input.stage),
        condition: clean(input.condition),
        template_code: input.templateCode,
        channels: [...input.channels],
        valid_hours: input.validHours ?? null,
        is_active: input.isActive ?? true,
        note: clean(input.note),
      };
      if (input.id === undefined)
        return read(stores.trigger.insert(values).id as string);
      read(input.id);
      stores.trigger.update(input.id, input.version as number, values);
      return read(input.id);
    });

  const listTriggers: TriggerApi["listTriggers"] = (query = {}) => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    if (query.event !== undefined) {
      where.push("event = ?");
      params.push(query.event);
    }
    if (typeof query.active === "boolean") {
      where.push("is_active = ?");
      params.push(query.active ? 1 : 0);
    }
    const search = context.searchWhere("search", query.query);
    where.push(...search.where);
    params.push(...search.params);
    return context
      .all<TriggerRow>(
        `${SELECT} WHERE ${where.join(" AND ")} ORDER BY event, name, id`,
        ...params
      )
      .map(toTrigger);
  };

  const removeTrigger = (id: TriggerId, version: number): void =>
    tx(() => {
      read(id);
      stores.trigger.remove(id, version);
    });

  /** Whether a trigger's condition holds; a problem when it cannot be evaluated. */
  const holds = (
    trigger: Trigger,
    event: EventDefinition,
    input: FireInput
  ): { ok: boolean; problem: string | null } => {
    if (trigger.condition === null) return { ok: true, problem: null };
    const compiled = compileFormula(trigger.condition, {
      result: { type: "boolean" },
      ...(event.variables === undefined ? {} : { variables: event.variables }),
    });
    // A condition saved under an older event declaration that no longer compiles.
    if (!compiled.ok)
      return {
        ok: false,
        problem: (compiled.issues[0] as FormulaIssue).message,
      };
    // A declared variable the event did not give reads as `boş` (formula asks for every one), and
    // a value of the wrong kind (a fraction at scale 2) is this trigger's problem, not the event's.
    const values = {
      ...Object.fromEntries(
        Object.keys(event.variables ?? {}).map((name) => [name, null])
      ),
      ...input.values,
    };
    let outcome: ReturnType<typeof evaluateFormula>;
    try {
      outcome = evaluateFormula(compiled.formula, values, {
        today: context.today(),
      });
    } catch (error) {
      return {
        ok: false,
        problem: fillText(texts.validation.conditionValues, {
          detail: messageOf(error),
        }),
      };
    }
    return outcome.ok
      ? { ok: outcome.value === true, problem: null }
      : { ok: false, problem: outcome.issue.message };
  };

  const fire = (input: FireInput): FireResult =>
    tx(() => {
      if (!Object.hasOwn(events, input.event))
        throw new TypeError(
          `fire: "${input.event}" is not one of the service's events (${Object.keys(events).join(", ")})`
        );
      if (typeof input.eventKey !== "string" || input.eventKey === "")
        throw new TypeError("fire: eventKey must be a non-empty string");
      const event = events[input.event] as EventDefinition;
      const recipients = input.recipients.map((recipient) =>
        context.recipient(recipient)
      );
      const result: FireResult = { matched: [], outcomes: [], problems: [] };
      for (const trigger of listTriggers({
        event: input.event,
        active: true,
      })) {
        if (
          trigger.status !== null &&
          trigger.status !== (input.status ?? null)
        )
          continue;
        if (trigger.stage !== null && trigger.stage !== (input.stage ?? null))
          continue;
        const { ok, problem } = holds(trigger, event, input);
        if (problem !== null)
          result.problems.push({ triggerId: trigger.id, message: problem });
        if (!ok) continue;
        result.matched.push(trigger.id);
        for (const recipient of recipients)
          result.outcomes.push({
            triggerId: trigger.id,
            outcome: deliver({
              recipient,
              templateCode: trigger.templateCode,
              channels: trigger.channels,
              data: input.data ?? {},
              key: `trigger:${trigger.id}:${input.eventKey}`,
              sourceType: input.subjectType,
              sourceId: input.subjectId,
              validHours: trigger.validHours,
              triggerId: trigger.id,
            }),
          });
      }
      return result;
    });

  return {
    saveTrigger,
    getTrigger: read,
    listTriggers,
    removeTrigger,
    fire,
  };
};

export { createTriggers };
export type { TriggerApi };
