import { mergeTexts, todayIso } from "@handijitcom/app-kit";
import type { Format } from "@handijitcom/app-kit";
import { searchWords } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  NodeOrigin,
  SqlStatement,
  SqlValue,
  Store,
  Transaction,
} from "@handijitcom/data/sqlite";
import type {
  Contact,
  ContactId,
  ContactListQuery,
  ContactListResult,
} from "@handijitcom/domain-party";
import {
  DEFAULT_LOW_SCORE,
  DEFAULT_PAGE,
  hasErrors,
  communicationError,
  COMMUNICATION_TEXTS,
  isPartyContact,
  LIMITS,
  resolveRecipient,
} from "@handijitcom/domain-communication";
import type {
  AudienceSource,
  EventDefinition,
  FieldErrors,
  CommunicationRefusal,
  ConsentPort,
  CommunicationEvent,
  CommunicationTextOverrides,
  CommunicationTexts,
  Recipient,
  RecipientInput,
  MessageSender,
  SenderProfile,
  TaskPort,
  TemplateSubject,
} from "@handijitcom/domain-communication";

import { COMMUNICATION_TABLES } from "./tables";

/** The contacts of `@handijitcom/domain-party` (`createCariStore(...).contacts`). */
type CommunicationContactPort = {
  get: (id: ContactId) => Contact | null;
  list: (query?: ContactListQuery) => ContactListResult;
};

/**
 * What a restored file knows of the node it replaced (data contract §12.3): a paired file
 * restored from a backup gets a new node id, and the peer then sends a full image (§11.2). The
 * port answers `null` only for a file that was never renewed and for a `new` or `branch_copy`
 * file (a branch copy also gets a new node id, but the node it was copied from goes on running
 * and sending its campaigns). Every restore is told, also one whose original installation may
 * still be running: it comes with `previousNodeRetired: false`, and an adoption is then refused
 * with `campaignPreviousNodeLive`, not `campaignNotAdoptable`.
 */
type CommunicationNodeRenewal = {
  /**
   * How this installation came to be (`@handijitcom/data`'s `NodeOrigin`). Only `restored` adopts:
   * a `branch_copy` or `new` file, or a `moved` one (which keeps its node id), adopts nothing.
   */
  origin: NodeOrigin;
  /** The node id this file had before it was renewed. */
  previousNodeId: string;
  /**
   * Whether the user confirmed, at the restore, that the installation the backup came from no
   * longer runs this company's file: a restore on the same computer replaces it; a restore onto
   * another computer does only when the old one is lost, broken or wiped. While it may still be
   * running it may still be sending the campaign, so nothing is adopted.
   */
  previousNodeRetired: boolean;
  /**
   * Whether the peer's first full image since the renewal has been applied. Until then the file
   * shows the recipients sent after the backup as waiting, and the consent register lacks the
   * opt-outs given since.
   */
  fullImageApplied: boolean;
};

/** Options of `createCommunicationService`. */
type CommunicationServiceOptions = {
  /**
   * The message add-on's sender (ORTAK §13): bound by the program only when the licence has the
   * add-on. Without it every message waits `queued` in the outbox and nothing is sent.
   */
  sender?: MessageSender;
  /**
   * The consent register a commercial message is checked against when it is queued and again
   * when it goes. Without it no commercial message is queued (`no-consent`).
   */
  consent?: ConsentPort;
  /**
   * The contacts of `@handijitcom/domain-party`: a `party.contact` recipient's name and addresses,
   * and the `party` broadcast lists. Without it those are refused (`noContacts`).
   */
  contacts?: CommunicationContactPort;
  /** Further sources of people for broadcast lists, by code (a site's flats, members by debt). */
  audienceSources?: Readonly<Record<string, AudienceSource>>;
  /** The events the program reports (`fire`), by name (`workorder.work_order.transitioned`). */
  events?: Readonly<Record<string, EventDefinition>>;
  /**
   * The kinds of record messages are about, by record type (`membership.match`), each with the
   * variables its templates read: a template of a subject (`subjectType`) reads only those (and
   * `recipient`), the editor lists them (`templateSubjects`) and the preview fills their samples.
   */
  subjects?: Readonly<Record<string, TemplateSubject>>;
  /** Opens a task for a low score (`@handijitcom/domain-reminder`, bound by the engine). */
  tasks?: TaskPort;
  /** Who sends commercial messages (required before one is queued; see `SenderProfile`). */
  senderProfile?: SenderProfile;
  /** A score at or below this opens a task. Default `DEFAULT_LOW_SCORE` (3). */
  lowScore?: number;
  /** The company's time zone, where "today" is taken. Default `Europe/Istanbul`. */
  timeZone?: string;
  /** The company's formats for templates (app-kit's `createFormat`). Default Turkish. */
  format?: Format;
  /** The program's words over `COMMUNICATION_TEXTS` (app-kit's `mergeTexts`). */
  texts?: CommunicationTextOverrides;
  /**
   * The node this restored file replaced, whether that installation no longer runs and whether
   * the peer's full image has arrived since (read at each `adoptCampaign`; `@handijitcom/data` and
   * `@handijitcom/sync` are to provide them, see the README, "Campaigns"). It answers `null` for a
   * file that was never renewed and for a `new` or `branch_copy` file, whose previous node may
   * still be running; a restore is always told, with `previousNodeRetired: false` while its
   * original may still run. Without it no campaign is adopted (`campaignAdoptUnsupported`),
   * and `campaignNotOwner` does not suggest adopting.
   */
  renewal?: () => CommunicationNodeRenewal | null;
  /** Told of every send, finished campaign and low score, inside its transaction. */
  onEvent?: (event: CommunicationEvent) => void;
};

/** The record stores of the module's tables (`@handijitcom/data`'s `createStore`). */
type CommunicationStores = {
  [Key in Exclude<keyof typeof COMMUNICATION_TABLES, "schema">]: Store;
};

/** What the parts of the service share. */
type Context = {
  data: DataContext;
  options: CommunicationServiceOptions;
  get: <T>(sql: string, ...params: SqlValue[]) => T | undefined;
  all: <T>(sql: string, ...params: SqlValue[]) => T[];
  tx: Transaction;
  stores: CommunicationStores;
  texts: CommunicationTexts;
  events: Readonly<Record<string, EventDefinition>>;
  subjects: Readonly<Record<string, TemplateSubject>>;
  lowScore: number;
  timeZone: string;
  /** The file's clock: an ISO 8601 UTC instant. */
  now: () => string;
  /** Today in the company's time zone. */
  today: () => string;
  emit: (event: CommunicationEvent) => void;
  fail: (
    reason: CommunicationRefusal,
    values?: Readonly<Record<string, string | number>>,
    fields?: FieldErrors
  ) => never;
  invalid: (fields: FieldErrors) => void;
  /** The contacts port, or `noContacts`. */
  contacts: () => CommunicationContactPort;
  /**
   * A recipient filled from its contact when it names one without an address. With `place` (a
   * broadcast list's member) a contact's region and address key also fill those it was not given.
   */
  recipient: (
    input: RecipientInput,
    options?: { place?: boolean }
  ) => Recipient;
  /** SQL conditions and parameters for a search text over a `search` column. */
  searchWhere: (
    column: string,
    text: string | undefined
  ) => { where: string[]; params: SqlValue[] };
  /** A list's offset and limit: default 0 and 50, at most 500. */
  page: (input: { offset?: number; limit?: number }) => {
    offset: number;
    limit: number;
  };
};

/** Whether a text a caller gave is missing: not a text, or only spaces. */
const blank = (value: unknown): boolean =>
  typeof value !== "string" || value.trim() === "";

/**
 * A contact's place as broadcast lists use it: its region is its city and district ("İstanbul /
 * Kadıköy"), its address key its address with them, so a campaign over contacts can go by region
 * and keep an address to one day. A port that gives fewer fields than domain-party's card leaves
 * them empty (an empty region, a null key).
 */
const placeOf = (
  contact: Partial<Pick<Contact, "city" | "district" | "address">>
): { region: string; addressKey: string | null } => {
  const city = contact.city?.trim() ?? "";
  const district = contact.district?.trim() ?? "";
  const address = contact.address?.trim() ?? "";
  return {
    region: [city, district].filter((part) => part !== "").join(" / "),
    addressKey: address === "" ? null : [address, district, city].join(", "),
  };
};

const RECORD_TYPE = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
const VARIABLE = /^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u;

/**
 * The program's subjects as it declared them, or a `TypeError` naming the first mistake: a
 * subject is a record type, and a variable a path of names outside `recipient` (the recipient's).
 */
const checkSubjects = (
  subjects: Readonly<Record<string, TemplateSubject>>
): Readonly<Record<string, TemplateSubject>> => {
  for (const [type, subject] of Object.entries(subjects)) {
    if (!RECORD_TYPE.test(type))
      throw new TypeError(
        `createCommunicationService: subject "${type}" is not a record type (package.entity)`
      );
    for (const name of Object.keys(subject.variables))
      if (
        !VARIABLE.test(name) ||
        name === "recipient" ||
        name.startsWith("recipient.")
      )
        throw new TypeError(
          `createCommunicationService: variable "${name}" of subject "${type}" is not a field path outside recipient`
        );
  }
  return subjects;
};

const createContext = (
  data: DataContext,
  options: CommunicationServiceOptions
): Context => {
  const subjects = checkSubjects(options.subjects ?? {});
  const timeZone = options.timeZone ?? "Europe/Istanbul";
  const texts = mergeTexts(COMMUNICATION_TEXTS, options.texts);
  // Prepared once per SQL text: the service's statements are a fixed set.
  const statements = new Map<string, SqlStatement>();
  const prepare = (sql: string): SqlStatement => {
    let statement = statements.get(sql);
    if (statement === undefined) {
      statement = data.db.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const stores = Object.fromEntries(
    Object.entries(COMMUNICATION_TABLES)
      .filter(([key]) => key !== "schema")
      .map(([key, table]) => [key, createStore<Row>(data, table)])
  ) as CommunicationStores;

  const fail: Context["fail"] = (reason, values = {}, fields = {}) => {
    throw communicationError(texts, reason, values, fields);
  };

  const contacts = (): CommunicationContactPort =>
    options.contacts ?? fail("noContacts");

  const recipient: Context["recipient"] = (input, { place = false } = {}) => {
    const contactRef = isPartyContact(input);
    const needsContact =
      contactRef &&
      ((input.phone ?? "") === "" ||
        (input.email ?? "") === "" ||
        (input.name ?? "") === "");
    // A list's member without a region or an address key takes its contact's, where there is a
    // contacts port: one with its addresses given needs none (no `noContacts` for the place).
    const needsPlace =
      place &&
      contactRef &&
      options.contacts !== undefined &&
      (blank(input.region) || blank(input.addressKey));
    const contact =
      needsContact || needsPlace
        ? contacts().get(input.partyId as ContactId)
        : null;
    if (!place || contact === null) return resolveRecipient(input, contact);
    const card = placeOf(contact);
    return resolveRecipient(
      {
        ...input,
        region: blank(input.region) ? card.region : input.region,
        addressKey: blank(input.addressKey)
          ? card.addressKey
          : input.addressKey,
      },
      contact
    );
  };

  const searchWhere: Context["searchWhere"] = (column, text) => {
    const words = searchWords(text ?? "", 8);
    return {
      where: words.map(() => `(' ' || ${column}) LIKE ?`),
      params: words.map((word) => `% ${word}%`),
    };
  };

  const page: Context["page"] = ({ offset, limit }) => ({
    offset:
      Number.isSafeInteger(offset) && (offset as number) > 0
        ? (offset as number)
        : 0,
    limit:
      Number.isSafeInteger(limit) && (limit as number) > 0
        ? Math.min(limit as number, LIMITS.page)
        : DEFAULT_PAGE,
  });

  return {
    data,
    options,
    get: <T>(sql: string, ...params: SqlValue[]) =>
      prepare(sql).get(...params) as T | undefined,
    all: <T>(sql: string, ...params: SqlValue[]) =>
      prepare(sql).all(...params) as T[],
    tx: data.transaction,
    stores,
    texts,
    events: options.events ?? {},
    subjects,
    lowScore: options.lowScore ?? DEFAULT_LOW_SCORE,
    timeZone,
    now: data.now,
    today: () => todayIso(data.now(), timeZone),
    emit: (event) => options.onEvent?.(event),
    fail,
    invalid: (fields) => {
      if (hasErrors(fields)) fail("invalidInput", {}, fields);
    },
    contacts,
    recipient,
    searchWhere,
    page,
  };
};

export { createContext, placeOf };
export type {
  Context,
  CommunicationContactPort,
  CommunicationNodeRenewal,
  CommunicationServiceOptions,
};
