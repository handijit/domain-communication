import { fillText } from "@handijitcom/app-kit";
import { isId } from "@handijitcom/data";
import type { ContactListQuery } from "@handijitcom/domain-party";
import {
  PARTY_CONTACT,
  LIMITS,
  resolveRecipient,
  validateAudienceInput,
} from "@handijitcom/domain-communication";
import type {
  Audience,
  AudienceId,
  AudienceInput,
  FieldErrors,
  CommunicationApi,
  PartyRef,
  Recipient,
} from "@handijitcom/domain-communication";
import { compareTr } from "@handijitcom/tr";

import type { Context } from "./context";
import { placeOf } from "./context";
import type { AudienceRow } from "./rows";
import { toAudience } from "./rows";

const SELECT = "SELECT * FROM communication_audience";
const PARTY = "party";
const PARTY_KINDS = ["all", "customer", "supplier", "employee", "other"];
const PARTY_STATUSES = ["active", "passive", "all"];
const PARTY_KEYS = new Set(["query", "kind", "status", "tagId", "groupId"]);
/** The contacts read from domain-party per page while a list is resolved. */
const PARTY_PAGE = 1_000;

type AudienceApi = Pick<
  CommunicationApi,
  | "saveAudience"
  | "getAudience"
  | "listAudiences"
  | "removeAudience"
  | "audienceMembers"
>;

/** The key of a list's member: its party, else its addresses. */
const memberKey = (member: Recipient): string =>
  member.partyId === null
    ? `@${member.phone ?? ""}|${member.email ?? ""}`
    : `${String(member.partyType)}:${member.partyId}`;

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

const createAudiences = (
  context: Context
): AudienceApi & { resolve: (audience: Audience) => Recipient[] } => {
  const { tx, stores, fail, invalid, texts } = context;
  const sources = context.options.audienceSources ?? {};

  const read = (id: string): Audience => {
    const row = context.get<AudienceRow>(
      `${SELECT} WHERE id = ? AND deleted_at IS NULL`,
      id
    );
    return row === undefined ? fail("audienceNotFound") : toAudience(row);
  };

  /** The `party` filter's own check: domain-party's contact query, nothing else. */
  const checkParty = (
    filter: Readonly<Record<string, unknown>>
  ): string | null => {
    const bad =
      Object.keys(filter).some((key) => !PARTY_KEYS.has(key)) ||
      (filter.query !== undefined && typeof filter.query !== "string") ||
      (filter.kind !== undefined &&
        !PARTY_KINDS.includes(filter.kind as string)) ||
      (filter.status !== undefined &&
        !PARTY_STATUSES.includes(filter.status as string)) ||
      [filter.tagId, filter.groupId].some(
        (value) =>
          value !== undefined && value !== null && !isId(value as string)
      );
    return bad ? texts.validation.invalidChoice : null;
  };

  const checkSource = (input: AudienceInput, fields: FieldErrors): void => {
    if (fields.source !== undefined || fields.filter !== undefined) return;
    const filter = input.filter ?? {};
    if (input.source === PARTY) {
      fields.filter = checkParty(filter) ?? undefined;
      return;
    }
    const source = Object.hasOwn(sources, input.source)
      ? sources[input.source]
      : undefined;
    if (source === undefined) {
      fields.source = fillText(texts.errors.unknownSource, {
        source: input.source,
      });
      return;
    }
    fields.filter = source.check?.(filter) ?? undefined;
  };

  const saveAudience = (input: AudienceInput): Audience =>
    tx(() => {
      const fields = validateAudienceInput(input, texts);
      checkSource(input, fields);
      invalid(fields);
      const values = {
        name: input.name.trim(),
        source: input.source,
        filter: { ...(input.filter ?? {}) },
        include: (input.include ?? []).map(({ partyType, partyId }) => ({
          partyType,
          partyId,
        })),
        exclude: (input.exclude ?? []).map(({ partyType, partyId }) => ({
          partyType,
          partyId,
        })),
        is_active: input.isActive ?? true,
        note: clean(input.note),
      };
      if (input.id === undefined)
        return read(stores.audience.insert(values).id as string);
      read(input.id);
      stores.audience.update(input.id, input.version as number, values);
      return read(input.id);
    });

  const listAudiences: AudienceApi["listAudiences"] = (query = {}) => {
    const search = context.searchWhere("search", query.query);
    return context
      .all<AudienceRow>(
        `${SELECT} WHERE ${["deleted_at IS NULL", ...search.where].join(" AND ")} ORDER BY name, id`,
        ...search.params
      )
      .map(toAudience)
      .sort((a, b) => compareTr(a.name, b.name) || a.id.localeCompare(b.id));
  };

  const removeAudience = (id: AudienceId, version: number): void =>
    tx(() => {
      read(id);
      if (
        context.get(
          "SELECT 1 FROM communication_campaign WHERE audience_id = ? AND deleted_at IS NULL AND status IN ('draft', 'running', 'paused')",
          id
        ) !== undefined
      )
        fail("audienceInUse");
      stores.audience.remove(id, version);
    });

  /**
   * The contacts a `party` filter selects, page by page, as recipients, each with its contact's
   * region and address key (`placeOf`).
   */
  const partyMembers = (
    filter: Readonly<Record<string, unknown>>
  ): Recipient[] => {
    const port = context.contacts();
    const found: Recipient[] = [];
    for (let offset = 0; ; offset += PARTY_PAGE) {
      const page = port.list({
        ...(filter as ContactListQuery),
        offset,
        limit: PARTY_PAGE,
      });
      for (const contact of page.rows)
        found.push(
          resolveRecipient(
            {
              partyType: PARTY_CONTACT,
              partyId: contact.id,
              ...placeOf(contact),
            },
            contact
          )
        );
      if (found.length > LIMITS.audience)
        fail("audienceTooLarge", { limit: LIMITS.audience });
      if (page.rows.length < PARTY_PAGE || offset + PARTY_PAGE >= page.total)
        return found;
    }
  };

  /** The people a list selects today: the filter's, plus those added, less those left out. */
  const resolve = (audience: Audience): Recipient[] => {
    let members: Recipient[];
    if (audience.source === PARTY) members = partyMembers(audience.filter);
    else {
      const source =
        (Object.hasOwn(sources, audience.source)
          ? sources[audience.source]
          : undefined) ?? fail("unknownSource", { source: audience.source });
      members = source
        .resolve(audience.filter, { limit: LIMITS.audience + 1 })
        .map((input) => context.recipient(input, { place: true }));
      if (members.length > LIMITS.audience)
        fail("audienceTooLarge", { limit: LIMITS.audience });
    }
    const left = new Set(
      audience.exclude.map(
        ({ partyType, partyId }) => `${partyType}:${partyId}`
      )
    );
    const seen = new Set<string>();
    const result: Recipient[] = [];
    const add = (recipient: Recipient): void => {
      const key = memberKey(recipient);
      if (left.has(key) || seen.has(key)) return;
      seen.add(key);
      result.push(recipient);
    };
    members.forEach(add);
    audience.include
      .map((party: PartyRef) => context.recipient(party, { place: true }))
      .forEach(add);
    return result.sort(
      (a, b) =>
        compareTr(a.name, b.name) || memberKey(a).localeCompare(memberKey(b))
    );
  };

  const audienceMembers: AudienceApi["audienceMembers"] = (id, query = {}) => {
    const members = resolve(read(id));
    const { limit } = context.page({ limit: query.limit ?? LIMITS.page });
    return { rows: members.slice(0, limit), total: members.length };
  };

  return {
    saveAudience,
    getAudience: read,
    listAudiences,
    removeAudience,
    audienceMembers,
    resolve,
  };
};

export { createAudiences };
export type { AudienceApi };
