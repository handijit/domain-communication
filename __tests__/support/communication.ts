import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { ContactInput } from "@handijitcom/domain-party";
import {
  createPartyStore,
  migratePartySchema,
} from "@handijitcom/domain-party/sqlite";

import type {
  CommunicationEvent,
  SendId,
  Template,
  TemplateInput,
} from "../../lib/index";
import type { CommunicationServiceOptions } from "../../lib/sqlite";
import {
  createCommunicationService,
  migrateCommunicationSchema,
} from "../../lib/sqlite";
import { createMemoryConsent, createMemoryTasks } from "../../lib/testing";

/** 12 November 2026, 10:00 in Istanbul (a Thursday). */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");

/** The sender of commercial messages every setup has unless it says otherwise. */
const SENDER = {
  identity: "Örnek Ltd. MERSİS: 0123456789012345",
  optOut: {
    sms: "RET yazıp 4609'a gönderin.",
    email: "Listeden çıkmak için yanıtlayın: RET.",
  },
};

/** The events of the tests' program. */
const EVENTS = {
  "workorder.work_order.transitioned": {
    label: "İş emri durumu değişti",
    subjectType: "workorder.work_order",
    statuses: ["open", "ready", "closed"],
    variables: {
      amount: { type: "number", scale: 2, nullable: true },
      kind: { type: "text", nullable: true },
    },
  },
  "scheduling.appointment.created": { label: "Randevu oluştu" },
} as const satisfies CommunicationServiceOptions["events"];

/** A fresh in-memory database with data's, domain-party's and this module's tables. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migratePartySchema(db);
  migrateCommunicationSchema(db);
  return db;
};

type SetupOptions = Partial<CommunicationServiceOptions> & {
  /** Leave the contacts port out. */
  withoutContacts?: boolean;
  /** The database file; default in memory. */
  path?: string;
  /** The clock's start. */
  start?: number;
};

/**
 * The service over a fresh database with domain-party's real contacts, a clock at `NOW`, signed
 * in as `ayse`, a tasks port that remembers, a consent register in memory (empty: `consent`
 * grants an address) and the events above. No sender unless the options give one: the outbox
 * keeps every message queued, as a program without the message add-on does.
 */
const setup = (options: SetupOptions = {}) => {
  const { withoutContacts, path, start, ...rest } = options;
  const db = openDb(path);
  let time = start ?? NOW;
  const clock = (): number => time;
  const data: DataContext = createDataContext(db, {
    now: clock,
    actor: () => "ayse",
  });
  const party = createPartyStore(data);
  const tasks = createMemoryTasks();
  const consents = createMemoryConsent();
  const events: CommunicationEvent[] = [];
  const service = createCommunicationService(data, {
    ...(withoutContacts === true ? {} : { contacts: party.contacts }),
    tasks,
    consent: consents,
    senderProfile: SENDER,
    events: EVENTS,
    onEvent: (event) => events.push(event),
    ...rest,
  });
  const contact = (input: Partial<ContactInput> & { name: string }) =>
    party.contacts.save({ kind: "customer", ...input });
  const template = (input: Partial<TemplateInput> = {}) =>
    service.saveTemplate({
      code: "ready",
      channel: "sms",
      name: "Cihazınız hazır",
      kind: "informational",
      body: "Sayın {{recipient.name}}, {{job.no}} numaralı işiniz hazır.",
      ...input,
    });
  /** Changes a saved template: its fields with the patch over them. */
  const edit = (saved: Template, patch: Partial<TemplateInput> = {}) =>
    service.saveTemplate({
      id: saved.id,
      version: saved.version,
      code: saved.code,
      channel: saved.channel,
      locale: saved.locale,
      name: saved.name,
      kind: saved.kind,
      syntax: saved.syntax,
      subject: saved.subject,
      body: saved.body,
      html: saved.html,
      whatsapp: saved.whatsapp,
      validHours: saved.validHours,
      isActive: saved.isActive,
      note: saved.note,
      subjectType: saved.subjectType,
      ...patch,
    });
  /** Gives an address (E.164 or e-mail) the commercial consent of every channel. */
  const consent = (to: string) => {
    consents.granted.add(to);
  };
  /** The outbox as the tests read it. */
  const outbox = {
    message: (id: string) => service.getMessage(id as SendId),
    messages: () => service.listOutbox({ limit: 500 }),
  };
  return {
    db,
    data,
    outbox,
    party,
    tasks,
    consents,
    events,
    service,
    contact,
    template,
    edit,
    consent,
    setNow: (next: number) => {
      time = next;
    },
    now: () => time,
  };
};

/** An id of a record of another package (a work order), a UUIDv7. */
const WORK_ORDER = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";
const WORK_ORDER_2 = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c72";

export { EVENTS, NOW, openDb, SENDER, setup, WORK_ORDER, WORK_ORDER_2 };
