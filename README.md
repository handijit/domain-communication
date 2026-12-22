# @handijitcom/domain-communication

[![npm](https://img.shields.io/npm/v/@handijitcom/domain-communication)](https://www.npmjs.com/package/@handijitcom/domain-communication)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-communication)](./LICENSE)

The messaging business layer of Han Dijit's desktop programs: message templates per channel
and language written in `@handijitcom/doc-template`'s safe template language, a ready text the
user copies or prints; event and stage triggers with `@handijitcom/formula` conditions; a
person's card (calls, visits, notes, scores); satisfaction scores that open a task when low; and
rule-based request extraction, on `communication_` tables in SQLite.

- **Nothing is sent.** The package has no outbox and no sender, and no integration is attached
  to it: a template is written for a recipient (`previewTemplate`) and the user copies or prints
  the text. A trigger tells the program which message an event calls for (`matchTriggers`); the
  program opens a task to tell the customer.
- **Safe templates.** Text, subject and HTML (values escaped) are compiled by
  `@handijitcom/doc-template`; no `eval`, no `Function`.
- Three entries (pure, `./sqlite`, `./testing`), ESM and CommonJS, 77 tests at 100 % coverage.

## Table of contents

1. [Requirements](#requirements)
2. [Installation](#installation)
3. [Quick start](#quick-start)
4. [API reference](#api-reference)
5. [Semantics](#semantics)
6. [Refusals](#refusals)
7. [Tables](#tables)
8. [Bundle size](#bundle-size)
9. [Migrating from 1.x](#migrating-from-1x)
10. [Merged cards](#merged-cards)
11. [Contributing](#contributing)
12. [Releasing](#releasing)
13. [License](#license)

## Requirements

Node 24 or later (`node:sqlite`); the pure entry also loads in Electron's renderer. Peers:
`@handijitcom/app-kit` ^1.0.0, `data` ^2.1.0, `date` ^1.0.0, `decimal` ^1.0.0, `doc-template`
^1.0.0, `domain-party` ^1.1.0 (types of the contacts port), `formula` ^1.0.0, `tr` ^1.1.0.

## Installation

```sh
npm install @handijitcom/domain-communication
```

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createCommunicationService,
  migrateCommunicationSchema,
} from "@handijitcom/domain-communication/sqlite";

const db = new DatabaseSync("company.sqlite");
migrateDataTables(db);
migrateCommunicationSchema(db);
const data = createDataContext(db);

const messages = createCommunicationService(data, {
  events: {
    "workorder.work_order.transitioned": {
      label: "İş emri durumu değişti",
      statuses: ["open", "ready"],
    },
  },
});

const ready = messages.saveTemplate({
  code: "ready",
  channel: "sms",
  name: "Aracınız hazır",
  body: "Sayın {{recipient.name}}, {{job.no}} numaralı işiniz hazır.",
});
messages.saveTrigger({
  name: "Hazır",
  event: "workorder.work_order.transitioned",
  status: "ready",
  templateCode: "ready",
  channels: ["sms"],
});

// The work order moved to `ready`: the program opens a "Müşteriye bilgi ver" task per match.
const { matched } = messages.matchTriggers({
  event: "workorder.work_order.transitioned",
  status: "ready",
});
// The text the user copies or prints.
const { text } = messages.previewTemplate(
  ready.id,
  { job: { no: "IE-42" } },
  { name: "Ali Veli", phone: "0532 123 45 67" }
);
// text === "Sayın Ali Veli, IE-42 numaralı işiniz hazır."
```

For an engine's migration chain, `COMMUNICATION_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `communication`, layer `domain`, its
tables and steps, nothing before it but `data` and `enginekit`.

## API reference

### Pure entry (`@handijitcom/domain-communication`)

Vocabularies (`CHANNELS`, `TEMPLATE_SYNTAXES`, `INTERACTION_CHANNELS`, `DIRECTIONS`,
`EXTRACT_KINDS`, `LIMITS`, `SCORE_RANGE`, `COMMUNICATION_RECORD_TYPES`, `PARTY_CONTACT`),
`COMMUNICATION_TEXTS`, `CommunicationError` with `REFUSAL_CODES`, the input checks
(`validate*Input`), rendering (`compileParts`, `renderParts`, `fieldsOfParts`, `templateData`),
rules (`resolveRecipient`, `addressOf`, `reachableChannels`, `isPartyContact`, `isLowScore`,
`summarizeScores`), `extractRequest`, and the bridge (`createCommunicationClient`,
`createCommunicationDispatcher`, `COMMUNICATION_API_METHODS`, `COMMUNICATION_WRITE_METHODS`).
Every type.

### `./sqlite`

`migrateCommunicationSchema`, `communicationSchemaVersion`, `COMMUNICATION_MODULE`,
`COMMUNICATION_SCHEMA_SQL`, `COMMUNICATION_SCHEMA_STEPS`, `COMMUNICATION_SCHEMA_VERSION`,
`COMMUNICATION_TABLES` and `createCommunicationService(data, options?)`. Options, all optional:
`contacts` (domain-party's contacts), `events`, `subjects`, `tasks` (domain-reminder),
`lowScore` (3), `timeZone` (`Europe/Istanbul`), `format`, `texts`, `onEvent`.

The service: templates (`saveTemplate`, `getTemplate`, `listTemplates`, `removeTemplate`,
`previewTemplate`, `templateSubjects`), triggers (`saveTrigger`, `getTrigger`, `listTriggers`,
`removeTrigger`, `matchTriggers`), the card (`recordInteraction`, `voidInteraction`,
`listInteractions`, `timeline`), satisfaction (`recordSatisfaction`, `updateSatisfaction`,
`satisfactionFor`, `satisfactionSummary`) and extraction (`saveExtractRule`,
`listExtractRules`, `removeExtractRule`, `extract`).

### `./testing`

`createMemoryTasks`, `asCommunicationClient`.

## Semantics

- **Recipients.** A phone is kept in E.164 (`@handijitcom/tr`'s `normalizePhone`, Turkish
  numbers); one it cannot read counts as no phone. A `party.contact` is filled from its card.
  The template reads the recipient under `recipient` (`{{recipient.name}}`, `.phone`, `.email`
  and the recipient's own `data`).
- **Triggers** wait for an event, optionally a status, a stage (servis E14:
  `workorder.work_order.transitioned`, `parts.wait.changed`) and a formula condition.
  `matchTriggers` answers the active ones that match. A declared variable the event does not
  give reads as `boş`; a value of the wrong kind is that trigger's problem, never the event's.
- **A trigger keeps its message.** A template change or removal that would leave a live trigger
  of the code without an active template for someone on its channels (by phone or by e-mail, in
  a language the code has, or in `tr`) is refused (`templateInUse`).

## Refusals

A `CommunicationError` (`@handijitcom/data`'s `ServiceError`) carries ORTAK §10's code and the
refusal in `details.reason` (a key of `COMMUNICATION_TEXTS.errors`): `INVALID`
(`invalidInput`, `unknownEvent`), `NOT_FOUND` (`templateNotFound`, `triggerNotFound`, …),
`CONFLICT` (`duplicateTemplate`, `templateInUse`, `alreadyRated`), `WRONG_STATUS`
(`alreadyVoided`), `BLOCKED` (`noContacts`). Data's `VERSION_CONFLICT` passes through.

## Tables

One schema step (`communication_schema` version 1).

| Table                        | Class                     | What it holds                                     |
| ---------------------------- | ------------------------- | ------------------------------------------------- |
| `communication_template`     | main                      | A template of one code, channel and language      |
| `communication_trigger`      | main                      | Which message an event calls for                  |
| `communication_interaction`  | ledger (bond `voided_by`) | A call, visit, note or message on a person's card |
| `communication_satisfaction` | main                      | A record's score (one per record) and its task    |
| `communication_extract_rule` | main                      | A request extraction rule                         |

Polymorphic references are `<role>_type` + `<role>_id` with `<short>.<entity>` values
(`party.contact`, `workorder.work_order`).

## Bundle size

Gzip, unminified as shipped (`npm run size`): pure entry 12.8 kB, `./sqlite` 10.2 kB,
`./testing` 0.7 kB.

## Migrating from 1.x

2.0.0 removes everything that sent a message (the programs have no integrations, ORTAK §13).
Nobody has an installed database yet, so the one schema step was changed in place.

| 1.x                                                                                         | 2.0.0                                                |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `fire` (wrote the outbox)                                                                   | `matchTriggers({ event, status?, stage?, values? })` |
| `send`, `getMessage`, `listOutbox`, `cancelMessage`, `dispatchOutbox`, `communication_send` | removed; `previewTemplate` gives the text to copy    |
| options `sender`, `consent`, `senderProfile`, `audienceSources`, `renewal`                  | removed                                              |
| broadcast lists and campaigns (`saveAudience` …, `saveCampaign` …, `runCampaigns`)          | removed                                              |
| template `kind`, `whatsapp`, `validHours`; trigger `validHours`                             | removed                                              |
| recipient `recipientType`, `region`, `addressKey`                                           | removed                                              |
| `TimelineEntry` `message`                                                                   | removed (interactions and scores)                    |
| events `queued`, `campaign-finished`                                                        | removed (`low-score` stays)                          |
| `createFakeSender`, `createMemoryConsent`                                                   | removed                                              |
| contacts port `list`                                                                        | removed (`get` only)                                 |

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves interactions and
satisfaction ratings, and the ratings' keys. Call it from domain-party's hooks, inside the merge's
transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    service.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    service.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version. Two ratings of
one subject both stay.

## Contributing

```sh
npm install
npm run verify   # lint, architecture, types, 77 tests at 100 % coverage, build, size, publint, attw, smoke
```

## Releasing

Add a CHANGELOG section, bump the version, push to `master`; the publish workflow runs
`verify` and publishes with provenance.

## License

MIT
