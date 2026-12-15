#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, and loads every entry by
# its published name as an ES module and as CommonJS, then runs real work through each: a
# migrated file, a template, a message queued without the message add-on (it stays queued and
# the notice says so), then sent through a fake sender. Run it after `npm run build`. Network
# access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/app-kit@^2.0.0" "@handijitcom/data@^2.1.0" "@handijitcom/date@^1.0.0" \
  "@handijitcom/decimal@^1.0.0" "@handijitcom/doc-template@^1.2.0" "@handijitcom/domain-party@^1.3.0" \
  "@handijitcom/formula@^1.0.0" "@handijitcom/tr@^1.1.0" "@handijitcom/tr-codes@^1.0.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { COMMUNICATION_TEXTS, isCommunicationError } from "@handijitcom/domain-communication";
import { createCommunicationService, migrateCommunicationSchema } from "@handijitcom/domain-communication/sqlite";
import { createFakeSender } from "@handijitcom/domain-communication/testing";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateCommunicationSchema(db);
const data = createDataContext(db);
const template = {
  code: "ready",
  channel: "sms",
  name: "Hazır",
  kind: "informational",
  body: "Sayın {{recipient.name}}, {{job.no}} hazır.",
};
const offline = createCommunicationService(data);
offline.saveTemplate(template);
const [outcome] = offline.send({
  templateCode: "ready",
  recipients: [{ name: "Ali", phone: "0532 123 45 67" }],
  data: { job: { no: "IE-1" } },
  idempotencyKey: "smoke",
});
const idle = await offline.dispatchOutbox();
let refused;
try {
  offline.getTemplate("yok");
} catch (error) {
  refused = error;
}
const sender = createFakeSender();
const online = createCommunicationService(data, { sender });
const result = await online.dispatchOutbox();
if (
  outcome.status !== "submitted" ||
  outcome.send.to !== "+905321234567" ||
  idle.notice !== COMMUNICATION_TEXTS.outbox.addonInactive ||
  idle.sent !== 0 ||
  !isCommunicationError(refused) ||
  refused.details.reason !== "templateNotFound" ||
  result.sent !== 1 ||
  sender.last().text !== "Sayın Ali, IE-1 hazır." ||
  online.getMessage(outcome.send.id).status !== "sent"
)
  throw new Error("ESM: the entries are broken");
db.close();
console.log("@handijitcom/domain-communication and its /sqlite, /testing entries: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");
const { migrateDataTables, createDataContext } = require("@handijitcom/data/sqlite");
const { CommunicationError, extractRequest } = require("@handijitcom/domain-communication");
const { COMMUNICATION_SCHEMA_VERSION, createCommunicationService, migrateCommunicationSchema } = require("@handijitcom/domain-communication/sqlite");
const { createMemoryConsent } = require("@handijitcom/domain-communication/testing");

if (
  new CommunicationError("x", "INVALID").name !== "CommunicationError" ||
  extractRequest("Tel 0532 123 45 67").fields.phone.value !== "+905321234567"
)
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
if (migrateCommunicationSchema(db).to !== COMMUNICATION_SCHEMA_VERSION) throw new Error("CJS: the sqlite entry is broken");
const service = createCommunicationService(createDataContext(db), {
  consent: createMemoryConsent(),
  senderProfile: { identity: "Örnek Ltd.", optOut: { sms: "RET 4609" } },
});
service.saveTemplate({ code: "promo", channel: "sms", name: "Kış", kind: "commercial", body: "İndirim" });
const [outcome] = service.send({ templateCode: "promo", recipients: [{ phone: "05321234567" }], idempotencyKey: "c" });
if (outcome.status !== "skipped" || outcome.reason !== "no-consent" || service.listOutbox().total !== 0)
  throw new Error("CJS: the sqlite and testing entries are broken");
console.log("@handijitcom/domain-communication and its /sqlite, /testing entries: CJS OK");
JS

node esm.mjs
node cjs.cjs
