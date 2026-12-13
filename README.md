# @handijitcom/domain-communication

[![npm](https://img.shields.io/npm/v/@handijitcom/domain-communication)](https://www.npmjs.com/package/@handijitcom/domain-communication)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-communication)](./LICENSE)

The messaging business layer of Han Dijit's desktop programs: message templates per channel
and language written in `@handijitcom/doc-template`'s safe template language, event and stage
triggers with `@handijitcom/formula` conditions, an **outbox** that keeps every message queued
until the message add-on's **sender** is attached, a **consent filter** for commercial messages,
broadcast lists, daily-capped campaigns, a person's card (messages, calls, visits, scores),
satisfaction scores that open a task when low, and rule-based request extraction, on
`communication_` tables in SQLite.

- **No integration inside.** The package sends nothing itself: the message add-on (SMS
  providers, WhatsApp, SMTP; ORTAK §13) registers a `MessageSender`. Without it the program works
  fully: messages wait `queued`, the outbox says the add-on is not active, nothing is refused.
- **Safe templates.** Text, subject, HTML (values escaped) and WhatsApp parameters are compiled by
  `@handijitcom/doc-template`; no `eval`, no `Function`.
- **Law first.** A commercial message carries the sender's identity and the refusal line, and is
  queued only with consent (6563 sayılı Kanun md. 6–8; Yönetmelik md. 8–9).
- Three entries (pure, `./sqlite`, `./testing`), ESM and CommonJS, 162 tests at 100 % coverage.

## Table of contents

1. [Requirements](#requirements)
2. [Installation](#installation)
3. [Quick start](#quick-start)
4. [The message add-on and the outbox](#the-message-add-on-and-the-outbox)
5. [API reference](#api-reference)
6. [Semantics](#semantics)
7. [Refusals](#refusals)
8. [Tables](#tables)
9. [Bundle size](#bundle-size)
10. [Migrating from @handijit/domain-communication](#migrating-from-handijitdomain-communication)
11. [Contributing](#contributing)
12. [Releasing](#releasing)
13. [License](#license)

## Requirements

Node 24 or later (`node:sqlite`); the pure entry also loads in Electron's renderer. Peers:
`@handijitcom/app-kit` ^1.0.0, `data` ^2.1.0, `date` ^1.0.0, `decimal` ^1.0.0, `doc-template`
^1.0.0, `domain-party` ^1.1.0 (types of the contacts port), `formula` ^1.0.0, `tr` ^1.1.0,
`tr-codes` ^1.0.0. No `connect-*` package.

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

// `addonEnabled`, `messageAddon` and `consentRegister` are the program's: `sender` only when
// the licence has the message add-on (engine-kit's `isAddonEnabled`).
const messages = createCommunicationService(data, {
  ...(addonEnabled ? { sender: messageAddon.sender } : {}),
  consent: consentRegister,
  senderProfile: {
    identity: "Örnek Ltd. Şti. MERSİS: 0123456789012345",
    optOut: { sms: "RET yazıp 4609'a gönderin." },
  },
});

messages.saveTemplate({
  code: "ready",
  channel: "sms",
  name: "Aracınız hazır",
  kind: "informational",
  body: "Sayın {{recipient.name}}, {{job.no}} numaralı işiniz hazır.",
});
const [outcome] = messages.send({
  templateCode: "ready",
  recipients: [{ name: "Ali Veli", phone: "0532 123 45 67" }],
  data: { job: { no: "IE-42" } },
  idempotencyKey: "work-order-42-ready",
});
// outcome.send.to === "+905321234567", outcome.send.status === "queued"

const result = await messages.dispatchOutbox(); // the program's scheduler calls this
// without the add-on: { senderActive: false, notice: "Mesaj eklentisi etkin değil: …", sent: 0, … }
```

For an engine's migration chain, `COMMUNICATION_MODULE` (same entry) declares the module as
`@handijitcom/engine-kit`'s `defineEngineModule` takes it: `communication`, layer `domain`, its
tables and steps, nothing before it but `data` and `enginekit`.

## The message add-on and the outbox

```ts
type MessageSender = {
  send: (message: OutgoingMessage) => SendResult | Promise<SendResult>;
};
type SendResult =
  | { status: "sent"; providerRef?: string | null }
  | { status: "failed"; reason: string };
```

`OutgoingMessage` is a queued outbox row as it goes: `id`, `idempotencyKey`, `channel`
(`sms`, `whatsapp`, `email`), `to` (E.164 or a lower-case e-mail), `recipientType`
(`BIREYSEL`, `TACIR`), `subject`, `text`, `html`, `whatsapp` (`name`, `language`, `params`,
`headerText`), `commercial`, `validUntil` and the party and source references.

| Situation                                           | What happens                                                                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| No sender                                           | Every message stays `queued`; `listOutbox` and `dispatchOutbox` answer `senderActive: false` and the Turkish `notice`. No error. |
| Sender attached                                     | `dispatchOutbox({ limit })` (default 100) hands this installation's queued messages over, oldest first, one at a time.           |
| Validity passed before it went                      | `expired` (the 24-hour cancel of a time-sensitive message).                                                                      |
| Commercial, consent withdrawn since it was queued   | `no_consent`.                                                                                                                    |
| Sender answers `sent`                               | `sent`, `sentAt`, `providerRef`.                                                                                                 |
| Sender answers `failed`, throws or answers nonsense | `failed` with the reason.                                                                                                        |
| A dispatch already running                          | `busy: true`, nothing done.                                                                                                      |
| User cancels                                        | `cancelMessage(id, version)`: only a queued message of this installation, not one with the sender.                               |

The consent port (`ConsentPort.allows({ channel, to, recipientType, partyType, partyId })`) is
the program's consent register: the add-on's İYS sync or consent marked by hand. Without it no
commercial message is queued. Informational messages never ask.

`outbound` is the port `@handijitcom/domain-reminder` declares (`ReminderSender`): a message
composed elsewhere is written to the same outbox.

## API reference

### Pure entry (`@handijitcom/domain-communication`)

Vocabularies (`CHANNELS`, `TEMPLATE_KINDS`, `OUTBOX_STATUSES`, `RECIPIENT_TYPES`,
`CAMPAIGN_STATUSES`, `CAMPAIGN_ORDERS`, `HOLD_REASONS`, `EXTRACT_KINDS`, `LIMITS`,
`TIME_SENSITIVE_HOURS`, `COMMUNICATION_RECORD_TYPES`, `PARTY_CONTACT`), `COMMUNICATION_TEXTS`,
`CommunicationError` with `REFUSAL_CODES`, the input checks (`validate*Input`), rendering
(`compileParts`, `renderParts`, `composeMessage`, `templateData`, `commercialFooter`,
`withFooter`), rules (`resolveRecipient`, `reachableChannels`, `planCampaign`, `sendsOn`,
`summarizeScores`, `canMoveCampaign`), `extractRequest`, and the bridge
(`createCommunicationClient`, `createCommunicationDispatcher`, `COMMUNICATION_API_METHODS`,
`COMMUNICATION_WRITE_METHODS`). Every type, `MessageSender` and `ConsentPort` included.

### `./sqlite`

`migrateCommunicationSchema`, `communicationSchemaVersion`, `COMMUNICATION_SCHEMA_SQL`,
`COMMUNICATION_SCHEMA_STEPS`, `COMMUNICATION_SCHEMA_VERSION`, `COMMUNICATION_TABLES` and
`createCommunicationService(data, options?)`. Options, all optional: `sender`, `consent`,
`senderProfile`, `contacts` (domain-party's contacts), `audienceSources`, `events`, `subjects`,
`tasks` (domain-reminder), `renewal`, `lowScore` (3), `timeZone` (`Europe/Istanbul`), `format`,
`texts`, `onEvent`.

The service: templates (`saveTemplate`, `getTemplate`, `listTemplates`, `removeTemplate`,
`previewTemplate`, `templateSubjects`), triggers (`saveTrigger`, …, `fire`), lists
(`saveAudience`, …, `audienceMembers`), campaigns (`saveCampaign`, `startCampaign`,
`pauseCampaign`, `resumeCampaign`, `cancelCampaign`, `adoptCampaign`, `runCampaigns`,
`campaignRecipients`, `campaignPlan`), the outbox (`send`, `getMessage`, `listOutbox`,
`cancelMessage`, `dispatchOutbox`, `outbound`), the card (`recordInteraction`,
`voidInteraction`, `listInteractions`, `timeline`), satisfaction (`recordSatisfaction`,
`updateSatisfaction`, `satisfactionFor`, `satisfactionSummary`) and extraction
(`saveExtractRule`, `listExtractRules`, `removeExtractRule`, `extract`).

### `./testing`

`createFakeSender` (keeps what it is given, answers `sent` or what it is told, sync or async),
`createMemoryConsent`, `createMemoryTasks`, `asCommunicationClient`.

## Semantics

- **Recipients.** A phone is kept in E.164 (`@handijitcom/tr`'s `normalizePhone`, Turkish
  numbers); one it cannot read counts as no phone. A `party.contact` is filled from its card.
  The template reads the recipient under `recipient` (`{{recipient.name}}`, `.phone`, `.email`
  and the recipient's own `data`).
- **Choosing the template.** The first channel the person is reachable on with an active
  template of the code, in their language or `tr`.
- **Why nobody got it** (`SkipReason`): `no-address`, `no-template`, `missing-fields`,
  `missing-data`, `render-error`, `no-sender`, `no-consent`. A campaign holds at the company's
  gaps (`HOLD_REASONS`); `no-address`, `missing-fields` and `no-consent` leave that person out
  without using the day's capacity.
- **Triggers** wait for an event, optionally a status, a stage (servis E14:
  `workorder.work_order.transitioned`, `parts.wait.changed`) and a formula condition. A declared
  variable the event does not give reads as `boş`; a value of the wrong kind is that trigger's
  problem, never the event's.
- **Campaigns** are owned by the installation that started them; a run that changes their
  recipients moves the campaign's version (`recipients_version`), so a stale screen gets
  `VERSION_CONFLICT`.

## Refusals

A `CommunicationError` (`@handijitcom/data`'s `ServiceError`) carries ORTAK §10's code and the
refusal in `details.reason` (a key of `COMMUNICATION_TEXTS.errors`): `INVALID`
(`invalidInput`, `unknownEvent`, `unknownSource`), `NOT_FOUND` (`templateNotFound`,
`messageNotFound`, …), `CONFLICT` (`duplicateTemplate`, `templateInUse`, `audienceInUse`,
`alreadyRated`), `WRONG_STATUS` (`campaignNotDraft`, `campaignState`, `alreadyVoided`,
`messageNotQueued`), `BLOCKED` (`noContacts`, `audienceEmpty`, `campaignNotOwner`, the adoption
refusals, `senderMissing`, `templateMissing`, `messageNotOwner`), `LIMIT_REACHED`
(`audienceTooLarge`). Data's `VERSION_CONFLICT` passes through.

## Tables

One schema step (`communication_schema` version 1).

| Table                              | Class                     | What it holds                                               |
| ---------------------------------- | ------------------------- | ----------------------------------------------------------- |
| `communication_template`           | main                      | A template of one code, channel and language                |
| `communication_trigger`            | main                      | Which message goes when an event happens                    |
| `communication_audience`           | main                      | A broadcast list: source, filter, people added and left out |
| `communication_campaign`           | main, `owner-node`        | A campaign; `recipients_version` moves with its recipients  |
| `communication_send`               | main, `owner-node`        | The outbox: address, text, status, what sent it             |
| `communication_campaign_recipient` | main, `owner-node`        | A campaign's frozen recipient and its message (`send_id`)   |
| `communication_interaction`        | ledger (bond `voided_by`) | A call, visit, note or message on a person's card           |
| `communication_satisfaction`       | main                      | A record's score (one per record) and its task              |
| `communication_extract_rule`       | main                      | A request extraction rule                                   |

Polymorphic references are `<role>_type` + `<role>_id` with `<short>.<entity>` values
(`party.contact`, `workorder.work_order`, `communication.campaign`).

## Bundle size

Gzip, unminified as shipped (`npm run size`): pure entry 19.0 kB, `./sqlite` 24.2 kB,
`./testing` 1.1 kB.

## Migrating from @handijit/domain-communication

| 0.8.2                                                                                | 1.0.0                                                                              |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `@handijit/domain-communication`                                                     | `@handijitcom/domain-communication`                                                |
| `Iletisim*`, `ILETISIM_*`, `iletisim_*` tables, `iletisim.*` record types            | `Communication*`, `COMMUNICATION_*`, `communication_*`, `communication.*`          |
| `messages` port (connect-messaging's outbox), required                               | own outbox (`communication_send`); optional `sender: MessageSender`                |
| consent decided by connect-messaging                                                 | `consent: ConsentPort`; commercial without consent is `no-consent`, not queued     |
| `sender: SenderProfile`                                                              | `senderProfile`                                                                    |
| service property `sender` (ReminderSender)                                           | `outbound`                                                                         |
| `sendFor(messageId)`                                                                 | `getMessage(id)`, `listOutbox`, `cancelMessage`, `dispatchOutbox`                  |
| `TimelineEntry.message` (connect's record) + `send`                                  | `message` (the outbox row)                                                         |
| event `sent`                                                                         | event `queued`                                                                     |
| channel `eposta`                                                                     | `email`                                                                            |
| `cari.contact`, source `cari`, `CARI_CONTACT`, `isCariContact`, `CariAudienceFilter` | `party.contact`, `party`, `PARTY_CONTACT`, `isPartyContact`, `PartyAudienceFilter` |
| `{{alici.ad}}`, `{{alici.telefon}}`, `{{alici.eposta}}`                              | `{{recipient.name}}`, `{{recipient.phone}}`, `{{recipient.email}}`                 |
| extraction fields `telefon`, `plaka`, `tarih`                                        | `phone`, `plate`, `date`                                                           |
| codes `TEMPLATE_IN_USE` …                                                            | ORTAK §10 codes, `details.reason: "templateInUse"` …                               |
| two schema steps                                                                     | one step                                                                           |

## Contributing

```sh
npm install
npm run verify   # lint, architecture, types, 162 tests at 100 % coverage, build, size, publint, attw, smoke
```

## Releasing

Add a CHANGELOG section, bump the version, push to `master`; the publish workflow runs
`verify` and publishes with provenance.

## License

MIT
