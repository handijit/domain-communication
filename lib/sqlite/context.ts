import { mergeTexts, todayIso } from "@handijitcom/app-kit";
import type { Format } from "@handijitcom/app-kit";
import { searchWords } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
  Store,
  Transaction,
} from "@handijitcom/data/sqlite";
import type { Contact, ContactId } from "@handijitcom/domain-party";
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
  EventDefinition,
  FieldErrors,
  CommunicationRefusal,
  CommunicationEvent,
  CommunicationTextOverrides,
  CommunicationTexts,
  Recipient,
  RecipientInput,
  TaskPort,
  TemplateSubject,
} from "@handijitcom/domain-communication";

import { COMMUNICATION_TABLES } from "./tables";

/** The contacts of `@handijitcom/domain-party` (`createCariStore(...).contacts`). */
type CommunicationContactPort = {
  get: (id: ContactId) => Contact | null;
};

/** Options of `createCommunicationService`. */
type CommunicationServiceOptions = {
  /**
   * The contacts of `@handijitcom/domain-party`: a `party.contact` recipient's name and
   * addresses. Without it such a recipient is refused (`noContacts`).
   */
  contacts?: CommunicationContactPort;
  /**
   * The events the program reports (`matchTriggers`), by name
   * (`workorder.work_order.transitioned`).
   */
  events?: Readonly<Record<string, EventDefinition>>;
  /**
   * The kinds of record messages are about, by record type (`membership.match`), each with the
   * variables its templates read: a template of a subject (`subjectType`) reads only those (and
   * `recipient`), the editor lists them (`templateSubjects`) and the preview fills their samples.
   */
  subjects?: Readonly<Record<string, TemplateSubject>>;
  /** Opens a task for a low score (`@handijitcom/domain-reminder`, bound by the engine). */
  tasks?: TaskPort;
  /** A score at or below this opens a task. Default `DEFAULT_LOW_SCORE` (3). */
  lowScore?: number;
  /** The company's time zone, where "today" is taken. Default `Europe/Istanbul`. */
  timeZone?: string;
  /** The company's formats for templates (app-kit's `createFormat`). Default Turkish. */
  format?: Format;
  /** The program's words over `COMMUNICATION_TEXTS` (app-kit's `mergeTexts`). */
  texts?: CommunicationTextOverrides;
  /** Told of every low score, inside its transaction. */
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
  /** A recipient filled from its contact when it names one without an address. */
  recipient: (input: RecipientInput) => Recipient;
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

  const recipient: Context["recipient"] = (input) => {
    const needsContact =
      isPartyContact(input) &&
      ((input.phone ?? "") === "" ||
        (input.email ?? "") === "" ||
        (input.name ?? "") === "");
    return resolveRecipient(
      input,
      needsContact ? contacts().get(input.partyId as ContactId) : null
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

export { createContext };
export type { Context, CommunicationContactPort, CommunicationServiceOptions };
