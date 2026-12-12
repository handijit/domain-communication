import {
  compileParts,
  reachableChannels,
  renderParts,
  templateData,
  validateTemplateInput,
} from "@handijitcom/domain-communication";
import type {
  Channel,
  CommunicationApi,
  Recipient,
  Template,
  TemplateId,
  TemplateInput,
  TemplateQuery,
  TemplateSubject,
  TemplateSubjectInfo,
} from "@handijitcom/domain-communication";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { compareTr } from "@handijitcom/tr";

import type { Context } from "./context";
import type { TemplateRow } from "./rows";
import { toTemplate } from "./rows";

const SELECT = "SELECT * FROM communication_template";

/** The unique key of a template: its code, channel and language. */
const variantKey = (code: string, channel: Channel, locale: string): string =>
  `${code}:${channel}:${locale}`;

/** The live templates of a code: how many, and the active ones as `channel:locale` keys. */
const variantsOf = (
  context: Context,
  code: string
): { live: number; active: Set<string> } => {
  const rows = context.all<{
    channel: Channel;
    locale: string;
    is_active: number;
  }>(
    "SELECT channel, locale, is_active FROM communication_template WHERE code = ? AND deleted_at IS NULL",
    code
  );
  return {
    live: rows.length,
    active: new Set(
      rows
        .filter((row) => row.is_active === 1)
        .map((row) => `${row.channel}:${row.locale}`)
    ),
  };
};

/**
 * Whether a person reachable on some of `channels` has no active template there, in their
 * language or in `tr`, among `active` (`channel:locale` keys): the service would leave them out
 * with `no-template`, as it picks a template. Someone reachable on none of them has no gap here
 * (`no-address`).
 */
const templateGap = (
  active: ReadonlySet<string>,
  person: Pick<Recipient, "phone" | "email" | "locale">,
  channels: readonly Channel[]
): boolean => {
  const reachable = reachableChannels(person, channels);
  return (
    reachable.length > 0 &&
    !reachable.some(
      (channel) =>
        active.has(`${channel}:${person.locale}`) || active.has(`${channel}:tr`)
    )
  );
};

/** Someone with only a phone, and someone with only an e-mail: the ways a person is reached. */
const PROBES = [
  { phone: "+", email: null },
  { phone: null, email: "@" },
] as const;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

/**
 * A subject's samples as data a template is rendered with: each variable's path made into
 * nested objects (`mac.rakip` → `{ mac: { rakip } }`); a variable without a sample is left out.
 */
const samplesOf = (subject: TemplateSubject): Record<string, unknown> => {
  const data: Record<string, unknown> = {};
  for (const [name, variable] of Object.entries(subject.variables)) {
    if (!Object.hasOwn(variable, "sample")) continue;
    const path = name.split(".");
    let node = data;
    for (const key of path.slice(0, -1)) {
      const next = node[key];
      if (typeof next !== "object" || next === null || Array.isArray(next))
        node[key] = {};
      node = node[key] as Record<string, unknown>;
    }
    node[path[path.length - 1] as string] = variable.sample;
  }
  return data;
};

type TemplateApi = Pick<
  CommunicationApi,
  | "saveTemplate"
  | "getTemplate"
  | "listTemplates"
  | "removeTemplate"
  | "previewTemplate"
  | "templateSubjects"
>;

/** The template the service sends: an active one of the code on the channel, in a language. */
type VariantLookup = (
  code: string,
  channel: Channel,
  locales: readonly string[]
) => Template | null;

const createTemplates = (
  context: Context
): TemplateApi & { variant: VariantLookup } => {
  const { tx, stores, fail, invalid } = context;

  const read = (id: string): Template => {
    const row = context.get<TemplateRow>(
      `${SELECT} WHERE id = ? AND deleted_at IS NULL`,
      id
    );
    return row === undefined ? fail("templateNotFound") : toTemplate(row);
  };

  const assertFree = (
    key: string,
    exceptId: string | null,
    input: TemplateInput
  ): void => {
    if (
      context.get(
        "SELECT 1 FROM communication_template WHERE variant_key = ? AND deleted_at IS NULL AND id IS NOT ?",
        key,
        exceptId
      ) !== undefined
    )
      fail("duplicateTemplate", {
        code: input.code,
        channel: context.texts.channels[input.channel],
        locale: input.locale ?? "tr",
      });
  };

  /** The channels each live trigger and unfinished campaign of a code sends it on. */
  const sendersOf = (code: string): Channel[][] =>
    context
      .all<{ channels: string }>(
        `SELECT channels FROM communication_trigger WHERE template_code = ? AND deleted_at IS NULL
         UNION ALL
         SELECT channels FROM communication_campaign WHERE template_code = ? AND deleted_at IS NULL
           AND status IN ('draft', 'running', 'paused')`,
        code,
        code
      )
      .map((row) => JSON.parse(row.channels) as Channel[]);

  /**
   * Makes a change to (or removes) a template of `code`, then refuses it (`templateInUse`, and
   * the transaction takes it back) when a live trigger or an unfinished campaign of the code
   * loses what it sends: the code's last template leaves it, or someone it reaches today (by
   * phone or by e-mail, in a language the code has an active template in, or in `tr`) would be
   * left without one. A trigger would then send them nothing and a campaign would hold. The
   * same change from another installation, brought by sync, holds the campaign instead.
   */
  const guarded = (code: string, write: () => void): void => {
    const before = variantsOf(context, code).active;
    write();
    const senders = sendersOf(code);
    if (senders.length === 0) return;
    const after = variantsOf(context, code);
    const locales = new Set([
      "tr",
      ...[...before].map((key) => key.slice(key.indexOf(":") + 1)),
    ]);
    const stranded =
      after.live === 0 ||
      senders.some((channels) =>
        [...locales].some((locale) =>
          PROBES.some((probe) => {
            const person = { ...probe, locale };
            return (
              !templateGap(before, person, channels) &&
              templateGap(after.active, person, channels)
            );
          })
        )
      );
    if (stranded) fail("templateInUse", { code });
  };

  const saveTemplate = (input: TemplateInput): Template =>
    tx(() => {
      invalid(validateTemplateInput(input, context.texts, context.subjects));
      const locale = input.locale ?? "tr";
      const key = variantKey(input.code, input.channel, locale);
      const values = {
        code: input.code,
        channel: input.channel,
        locale,
        variant_key: key,
        name: input.name.trim(),
        kind: input.kind,
        syntax: input.syntax ?? "full",
        subject: clean(input.subject),
        body: input.body,
        html: clean(input.html),
        whatsapp:
          input.channel === "whatsapp" && input.whatsapp
            ? {
                name: input.whatsapp.name,
                language: input.whatsapp.language,
                params: [...input.whatsapp.params],
              }
            : null,
        valid_hours: input.validHours ?? null,
        is_active: input.isActive ?? true,
        note: clean(input.note),
        subject_type: clean(input.subjectType),
      };
      if (input.id === undefined) {
        assertFree(key, null, input);
        return read(stores.template.insert(values).id as string);
      }
      const current = read(input.id);
      assertFree(key, input.id, input);
      guarded(current.code, () =>
        stores.template.update(current.id, input.version as number, values)
      );
      return read(input.id);
    });

  const listTemplates = (
    query: TemplateQuery = {}
  ): { rows: Template[]; total: number } => {
    const where = ["deleted_at IS NULL"];
    const params: SqlValue[] = [];
    const search = context.searchWhere("search", query.query);
    where.push(...search.where);
    params.push(...search.params);
    if (query.code !== undefined) {
      where.push("code = ?");
      params.push(query.code);
    }
    if (query.channel !== undefined) {
      where.push("channel = ?");
      params.push(query.channel);
    }
    if (query.kind !== undefined) {
      where.push("kind = ?");
      params.push(query.kind);
    }
    if (query.subjectType !== undefined) {
      where.push("subject_type = ?");
      params.push(query.subjectType);
    }
    if (typeof query.active === "boolean") {
      where.push("is_active = ?");
      params.push(query.active ? 1 : 0);
    }
    const { offset, limit } = context.page(query);
    const clause = where.join(" AND ");
    const total = (
      context.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM communication_template WHERE ${clause}`,
        ...params
      ) as { n: number }
    ).n;
    const rows = context
      .all<TemplateRow>(
        `${SELECT} WHERE ${clause} ORDER BY code, channel, locale, id LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      )
      .map(toTemplate);
    return { rows, total };
  };

  const removeTemplate = (id: TemplateId, version: number): void =>
    tx(() => {
      const template = read(id);
      guarded(template.code, () => stores.template.remove(id, version));
    });

  const previewTemplate: TemplateApi["previewTemplate"] = (
    id,
    data = {},
    recipient = {}
  ) => {
    const template = read(id);
    const subject =
      template.subjectType !== null &&
      Object.hasOwn(context.subjects, template.subjectType)
        ? (context.subjects[template.subjectType] as TemplateSubject)
        : null;
    return renderParts(
      compileParts(template),
      templateData(
        subject === null ? data : { ...samplesOf(subject), ...data },
        context.recipient(recipient)
      ),
      {
        ...(context.options.format === undefined
          ? {}
          : { format: context.options.format }),
        today: context.today(),
      }
    );
  };

  const templateSubjects = (): TemplateSubjectInfo[] =>
    Object.entries(context.subjects)
      .map(([subjectType, subject]) => ({
        subjectType,
        label: subject.label,
        variables: Object.entries(subject.variables).map(
          ([name, variable]) => ({
            name,
            label: variable.label,
            sample: variable.sample ?? null,
          })
        ),
      }))
      // A stable sort: subjects of one label stay in the order the program declared them.
      .sort((a, b) => compareTr(a.label, b.label));

  const variant: VariantLookup = (code, channel, locales) => {
    for (const locale of locales) {
      const row = context.get<TemplateRow>(
        `${SELECT} WHERE variant_key = ? AND is_active = 1 AND deleted_at IS NULL`,
        variantKey(code, channel, locale)
      );
      if (row !== undefined) return toTemplate(row);
    }
    return null;
  };

  return {
    saveTemplate,
    getTemplate: read,
    listTemplates,
    removeTemplate,
    previewTemplate,
    templateSubjects,
    variant,
  };
};

export { createTemplates, templateGap, variantsOf };
export type { TemplateApi, VariantLookup };
