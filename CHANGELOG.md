# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.1] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [2.1.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves interactions and
  satisfaction ratings, and the ratings' keys inside the merge's transaction (`SubjectMover`,
  `SubjectMove`). Two ratings of one subject both stay.

## [2.0.0] - 2026-12-19

Nothing is sent any more (D43, owner, 19 Dec 2026: no add-ons, no integrations). A template is a
ready text the user copies or prints; a trigger tells the program which message an event calls
for. Nobody has an installed database yet, so the one schema step was changed in place.

### Breaking

- `fire` is replaced by `matchTriggers({ event, status?, stage?, values? })`: it answers the
  active triggers that match (`TriggerMatch`: `matched`, `problems`) and writes nothing.
  `FireInput` and `FireResult` are gone (`TriggerMatchInput`, `TriggerMatch`).
- `previewTemplate`'s `RenderedMessage` has no `params`; `TemplateParts` has no `channel` or
  `whatsapp`; `renderParts` takes no `footer`.
- The contacts port is `get` only.

### Removed

- The outbox and the message add-on's sender: `send`, `getMessage`, `listOutbox`,
  `cancelMessage`, `dispatchOutbox`, `MessageSender`, `OutgoingMessage`, `SendResult`,
  `SendRecord`, `SendOutcome`, `SkipReason`, `DispatchResult`, `OutboxPage`, `OutboxQuery`,
  `OutboxStatus`, `OUTBOX_STATUSES`, `QueuedWhatsapp`, the `OutboundMessage`/`OutboundResult`
  types, the table `communication_send`, the texts `outbox` ("Mesaj eklentisi …"), `skip`,
  `outboxStatuses` and the `message*` refusals.
- Consent and commercial messages: `ConsentPort`, `ConsentQuery`, `SenderProfile`, the options
  `consent` and `senderProfile`, `commercialFooter`, `withFooter`, `composeMessage`,
  `ComposedMessage`, `TEMPLATE_KINDS`, `TemplateKind`, a template's `kind` (and the `kind`
  filter), `RECIPIENT_TYPES`, `RecipientType`, a recipient's `recipientType`.
- WhatsApp's approved templates and validity: `WhatsappSpec`, a template's `whatsapp`,
  `validHours` on templates and triggers, `TIME_SENSITIVE_HOURS`, `LIMITS.validHours`.
- Broadcast lists and campaigns: `saveAudience`, `getAudience`, `listAudiences`,
  `removeAudience`, `audienceMembers`, `saveCampaign`, `getCampaign`, `listCampaigns`,
  `startCampaign`, `pauseCampaign`, `resumeCampaign`, `cancelCampaign`, `adoptCampaign`,
  `runCampaigns`, `campaignRecipients`, `campaignPlan`, `planCampaign`, `sendsOn`,
  `canMoveCampaign`, `CAMPAIGN_*`, `HOLD_REASONS`, `RECIPIENT_STATUSES`, `DEFAULT_CHANNELS`,
  `validateAudienceInput`, `validateCampaignInput`, their types and ids, the options
  `audienceSources` and `renewal` (`CommunicationNodeRenewal`), a recipient's `region` and
  `addressKey`, the tables `communication_audience`, `communication_campaign` and
  `communication_campaign_recipient`, the events `queued` and `campaign-finished`, the
  `LIMIT_REACHED` code.
- A timeline's `message` entries.
- `…/testing`: `createFakeSender`, `createMemoryConsent`.
- The peer `@handijitcom/tr-codes`.

## [1.3.4] - 2026-12-19

### Changed

- Works with `@handijitcom/app-kit` 7 (peer `|| ^7.0.0`): the license-key model (D43) changes only
  a program's start, frame and settings, nothing this package uses.
- Doc comments name the license (not the trial or the subscription) as what makes the program read-only.

## [1.3.3] - 2026-12-18

### Changed

- Works with `@handijitcom/app-kit` 6 (peer `|| ^6.0.0`): Back is now the shell's (owner, 18 Dec 2026, S1).

## [1.3.2] - 2026-12-16

### Changed

- Accepts `@handijitcom/app-kit` 5 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0 || ^5.0.0`): 5 changes only the program frame
  (D41: Eklentiler in the menu, the sign-in gate), nothing this package uses.

## [1.3.1] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 4 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0`): 4.0 removed only the feature
  switches and the menu limit, which this package never used.

## [1.3.0] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 3 (peer `^1.0.0 || ^2.0.0 || ^3.0.0`); tests run
  against it. The smoke test installs the peers at the lockfile's versions
  (`@handijitcom/config`'s `handijit-smoke-install`).

## [1.2.0] - 2026-12-15

### Changed

- Accepts the new majors; tests and the smoke test run against ui 4 and app-kit 2. Peers:
  `@handijitcom/app-kit` `^1.0.0 || ^2.0.0`.

## [1.1.0] - 2026-12-13

### Added

- `COMMUNICATION_MODULE` from `/sqlite`: the module (`communication`) for `@handijitcom/engine-kit`'s migration
  chain, so an engine declares it without an adapter.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-communication` 0.8.2,
unpublished and used by no program. The archive build (on its old peers, its in-memory outbox
standing in for connect-messaging) and this one were run side by side on 18,537 calls (10,000
random pure calls, 40 random SQLite worlds of 25 sends and events, 20 campaign worlds over 12
days); they differ only in the two deliberate changes below (a commercial message without
consent is not queued; a phone that is not a Turkish number is no address).

### Changed

- **No `connect-messaging` peer.** The package keeps its own outbox (`communication_send`, a
  main table merged `owner-node`): `queued`, `sent`, `failed`, `cancelled`, `expired`,
  `no_consent`. The message add-on registers an optional `MessageSender`
  (`createCommunicationService(data, { sender })`); without it every message stays queued and
  `listOutbox` / `dispatchOutbox` say the add-on is not active, without an error. New methods:
  `getMessage`, `listOutbox`, `cancelMessage`, `dispatchOutbox` (replaces `sendFor`).
- **Consent filter here.** A commercial message is queued only when the `consent` port allows
  it, and checked again when it goes; otherwise `no-consent` (a skip reason, not a queued row;
  in a campaign it does not use the day's capacity).
- **Renamed** to English names (ORTAK §2): `communication_` tables and `communication.*` record
  types, `Communication*` names, `party.contact`, channel `email`, template recipient
  `recipient.name/phone/email`, extraction fields `phone`, `plate`, `date`, the option
  `senderProfile`, the service's ReminderSender port `outbound`, the event `queued`.
- **Refusals** carry ORTAK §10 codes with `details.reason`.
- **Phones in E.164** (ORTAK §6); e-mail addresses lower-case in the outbox.
- **One schema step**; a campaign's `recipients_version` moves its optimistic lock when a run
  or an adoption changes its recipients.
- **Adoption** also takes over the campaign's queued messages.
- **Trigger conditions** on `@handijitcom/formula` 1.0: a declared variable the event does not
  give reads as `boş`, and a value of the wrong kind is that trigger's problem.

### Removed

- The `connect-messaging` peer and port (`messages`), `createMemoryMessages`, the
  `program-tools` contract step, the peers check script, the version 1 → 2 migration.
