import { fillText } from "@handijitcom/app-kit";
import {
  DEFAULT_EXTRACT_RULES,
  extractRequest,
  isLowScore,
  SCORE_RANGE,
  summarizeScores,
  validateExtractRuleInput,
  validateInteractionInput,
  validateSatisfactionInput,
  validateSatisfactionPatch,
} from "@handijitcom/domain-communication";
import type {
  ExtractResult,
  ExtractRule,
  ExtractRuleId,
  ExtractRuleInput,
  CommunicationApi,
  Interaction,
  InteractionId,
  InteractionInput,
  Satisfaction,
  SatisfactionInput,
  TaskRef,
  TimelineEntry,
} from "@handijitcom/domain-communication";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { addDays, zonedTimeToInstant } from "@handijitcom/date";

import type { Context } from "./context";
import type {
  ExtractRuleRow,
  InteractionRow,
  SatisfactionRow,
  SendRow,
} from "./rows";
import { toExtractRule, toInteraction, toSatisfaction, toSend } from "./rows";

type RecordsApi = Pick<
  CommunicationApi,
  | "recordInteraction"
  | "voidInteraction"
  | "listInteractions"
  | "timeline"
  | "recordSatisfaction"
  | "updateSatisfaction"
  | "satisfactionFor"
  | "satisfactionSummary"
  | "saveExtractRule"
  | "listExtractRules"
  | "removeExtractRule"
  | "extract"
>;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

const createRecords = (context: Context): RecordsApi => {
  const { tx, stores, fail, invalid, texts } = context;

  // Interactions ---------------------------------------------------------------------------

  const interaction = (id: string): Interaction => {
    const row = context.get<InteractionRow>(
      "SELECT * FROM communication_interaction WHERE id = ?",
      id
    );
    return row === undefined ? fail("interactionNotFound") : toInteraction(row);
  };

  const recordInteraction = (input: InteractionInput): Interaction =>
    tx(() => {
      invalid(validateInteractionInput(input, texts));
      const row = stores.interaction.insert({
        party_type: input.partyType,
        party_id: input.partyId,
        subject_type: clean(input.subjectType),
        subject_id: clean(input.subjectId),
        channel: input.channel,
        direction: input.direction,
        summary: input.summary.trim(),
        occurred_at: input.occurredAt ?? context.now(),
        voids: null,
        voided_by: null,
        created_by: context.data.actor(),
      });
      return interaction(row.id as string);
    });

  const voidInteraction = (id: InteractionId, reason: string): Interaction =>
    tx(() => {
      const original = interaction(id);
      if (original.voidedBy !== null || original.voids !== null)
        fail("alreadyVoided");
      if (typeof reason !== "string" || reason.trim() === "")
        fail("invalidInput", {}, { reason: texts.validation.required });
      const row = stores.interaction.insert({
        party_type: original.partyType,
        party_id: original.partyId,
        subject_type: original.subjectType,
        subject_id: original.subjectId,
        channel: "note",
        direction: "out",
        summary: fillText(texts.voided, { reason: reason.trim() }),
        occurred_at: context.now(),
        voids: id,
        voided_by: null,
        created_by: context.data.actor(),
      });
      stores.interaction.link(id, "voided_by", row.id as string);
      return interaction(row.id as string);
    });

  const listInteractions: RecordsApi["listInteractions"] = (query = {}) => {
    const where: string[] = [];
    const params: SqlValue[] = [];
    const pairs: [string, string | undefined][] = [
      ["party_type", query.partyType],
      ["party_id", query.partyId],
      ["subject_type", query.subjectType],
      ["subject_id", query.subjectId],
    ];
    for (const [column, value] of pairs)
      if (value !== undefined) {
        where.push(`${column} = ?`);
        params.push(value);
      }
    if (query.includeVoided !== true)
      where.push("voids IS NULL", "voided_by IS NULL");
    const clause = where.length === 0 ? "1 = 1" : where.join(" AND ");
    const { offset, limit } = context.page(query);
    return {
      rows: context
        .all<InteractionRow>(
          `SELECT * FROM communication_interaction WHERE ${clause} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`,
          ...params,
          limit,
          offset
        )
        .map(toInteraction),
      total: (
        context.get<{ n: number }>(
          `SELECT COUNT(*) AS n FROM communication_interaction WHERE ${clause}`,
          ...params
        ) as { n: number }
      ).n,
    };
  };

  // Satisfaction -----------------------------------------------------------------------------

  const satisfaction = (id: string): Satisfaction => {
    const row = context.get<SatisfactionRow>(
      "SELECT * FROM communication_satisfaction WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined
      ? fail("satisfactionNotFound")
      : toSatisfaction(row);
  };

  /** Opens the task of a low score once, and tells the program. */
  const onScore = (current: Satisfaction): Satisfaction => {
    if (!isLowScore(current.score, context.lowScore) || current.taskId !== null)
      return current;
    const task: TaskRef | null =
      context.options.tasks?.open({
        targetType: current.subjectType,
        targetId: current.subjectId,
        partyType: current.partyType,
        partyId: current.partyId,
        title: fillText(texts.task.lowScore, {
          score: current.score,
          max: SCORE_RANGE.max,
        }),
        note: current.note,
        score: current.score,
      }) ?? null;
    const updated =
      task === null
        ? current
        : toSatisfaction(
            stores.satisfaction.update(current.id, current.version, {
              task_type: task.type,
              task_id: task.id,
            }) as unknown as SatisfactionRow
          );
    context.emit({ type: "low-score", satisfaction: updated, task });
    return updated;
  };

  const recordSatisfaction = (input: SatisfactionInput): Satisfaction =>
    tx(() => {
      invalid(validateSatisfactionInput(input, texts));
      const key = `${input.subjectType}:${input.subjectId}`;
      if (
        context.get(
          "SELECT 1 FROM communication_satisfaction WHERE subject_key = ? AND deleted_at IS NULL",
          key
        ) !== undefined
      )
        fail("alreadyRated");
      const row = stores.satisfaction.insert({
        subject_type: input.subjectType,
        subject_id: input.subjectId,
        subject_key: key,
        party_type: clean(input.partyType),
        party_id: clean(input.partyId),
        score: input.score,
        note: clean(input.note),
        channel: input.channel ?? null,
        recorded_at: input.recordedAt ?? context.now(),
        task_type: null,
        task_id: null,
      });
      return onScore(satisfaction(row.id as string));
    });

  const updateSatisfaction: RecordsApi["updateSatisfaction"] = (
    id,
    version,
    patch
  ) =>
    tx(() => {
      satisfaction(id);
      invalid(validateSatisfactionPatch(patch, texts));
      stores.satisfaction.update(id, version, {
        ...(patch.score === undefined ? {} : { score: patch.score }),
        ...(patch.note === undefined ? {} : { note: clean(patch.note) }),
        ...(patch.channel === undefined ? {} : { channel: patch.channel }),
      });
      return onScore(satisfaction(id));
    });

  const satisfactionFor: RecordsApi["satisfactionFor"] = (
    subjectType,
    subjectId
  ) => {
    const row = context.get<SatisfactionRow>(
      "SELECT * FROM communication_satisfaction WHERE subject_key = ? AND deleted_at IS NULL",
      `${subjectType}:${subjectId}`
    );
    return row === undefined ? null : toSatisfaction(row);
  };

  const satisfactionSummary: RecordsApi["satisfactionSummary"] = (
    query = {}
  ) => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    if (query.subjectType !== undefined) {
      where.push("subject_type = ?");
      params.push(query.subjectType);
    }
    // A company day runs from its midnight in the company's time zone (data contract §5.2).
    const midnight = (day: string): string =>
      new Date(
        zonedTimeToInstant(day, "00:00", { timeZone: context.timeZone })
      ).toISOString();
    if (query.from !== undefined) {
      where.push("recorded_at >= ?");
      params.push(midnight(query.from));
    }
    if (query.to !== undefined) {
      where.push("recorded_at < ?");
      params.push(midnight(addDays(query.to, 1)));
    }
    const scores = context
      .all<{ score: number }>(
        `SELECT score FROM communication_satisfaction WHERE ${where.join(" AND ")}`,
        ...params
      )
      .map((row) => row.score);
    return summarizeScores(scores, context.lowScore);
  };

  // Timeline ---------------------------------------------------------------------------------

  const timeline: RecordsApi["timeline"] = (query) => {
    const { limit } = context.page({
      ...(query.limit === undefined ? {} : { limit: query.limit }),
    });
    const before = query.before ?? "9999-12-31T23:59:59.999Z";
    const entries: TimelineEntry[] = [
      ...context
        .all<SendRow>(
          "SELECT * FROM communication_send WHERE party_type = ? AND party_id = ? AND deleted_at IS NULL AND created_at < ? ORDER BY created_at DESC, id DESC LIMIT ?",
          query.partyType,
          query.partyId,
          before,
          limit
        )
        .map((row): TimelineEntry => ({
          kind: "message",
          at: row.created_at,
          message: toSend(row),
        })),
      ...context
        .all<InteractionRow>(
          "SELECT * FROM communication_interaction WHERE party_type = ? AND party_id = ? AND voids IS NULL AND voided_by IS NULL AND occurred_at < ? ORDER BY occurred_at DESC LIMIT ?",
          query.partyType,
          query.partyId,
          before,
          limit
        )
        .map((row): TimelineEntry => ({
          kind: "interaction",
          at: row.occurred_at,
          interaction: toInteraction(row),
        })),
      ...context
        .all<SatisfactionRow>(
          "SELECT * FROM communication_satisfaction WHERE party_type = ? AND party_id = ? AND deleted_at IS NULL AND recorded_at < ? ORDER BY recorded_at DESC LIMIT ?",
          query.partyType,
          query.partyId,
          before,
          limit
        )
        .map((row): TimelineEntry => ({
          kind: "satisfaction",
          at: row.recorded_at,
          satisfaction: toSatisfaction(row),
        })),
    ];
    return entries
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, limit);
  };

  // Extraction rules ---------------------------------------------------------------------------

  const rule = (id: string): ExtractRule => {
    const row = context.get<ExtractRuleRow>(
      "SELECT * FROM communication_extract_rule WHERE id = ? AND deleted_at IS NULL",
      id
    );
    return row === undefined ? fail("extractRuleNotFound") : toExtractRule(row);
  };

  const saveExtractRule = (input: ExtractRuleInput): ExtractRule =>
    tx(() => {
      invalid(validateExtractRuleInput(input, texts));
      const values = {
        name: input.name.trim(),
        field: input.field,
        kind: input.kind,
        pattern: input.kind === "pattern" ? (input.pattern as string) : null,
        keywords:
          input.kind === "keyword"
            ? (input.keywords as string[]).map((word) => word.trim())
            : [],
        value: clean(input.value),
        priority: input.priority ?? 0,
        is_active: input.isActive ?? true,
      };
      if (input.id === undefined)
        return rule(stores.extractRule.insert(values).id as string);
      rule(input.id);
      stores.extractRule.update(input.id, input.version as number, values);
      return rule(input.id);
    });

  const listExtractRules: RecordsApi["listExtractRules"] = (query = {}) => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    if (typeof query.active === "boolean") {
      where.push("is_active = ?");
      params.push(query.active ? 1 : 0);
    }
    return context
      .all<ExtractRuleRow>(
        `SELECT * FROM communication_extract_rule WHERE ${where.join(" AND ")} ORDER BY priority DESC, name, id`,
        ...params
      )
      .map(toExtractRule);
  };

  const removeExtractRule = (id: ExtractRuleId, version: number): void =>
    tx(() => {
      rule(id);
      stores.extractRule.remove(id, version);
    });

  const extract = (text: string): ExtractResult =>
    extractRequest(
      text,
      [
        ...listExtractRules({ active: true }).map((saved) => ({
          id: saved.id,
          field: saved.field,
          kind: saved.kind,
          pattern: saved.pattern,
          keywords: saved.keywords,
          value: saved.value,
          priority: saved.priority,
        })),
        ...DEFAULT_EXTRACT_RULES,
      ],
      { today: context.today() }
    );

  return {
    recordInteraction,
    voidInteraction,
    listInteractions,
    timeline,
    recordSatisfaction,
    updateSatisfaction,
    satisfactionFor,
    satisfactionSummary,
    saveExtractRule,
    listExtractRules,
    removeExtractRule,
    extract,
  };
};

export { createRecords };
export type { RecordsApi };
