#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, and loads every entry by
# its published name as an ES module and as CommonJS, then runs real work through each: a
# migrated file, a template written for a recipient, a trigger matched, a low score's task.
# Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npx --prefix "$ROOT" handijit-smoke-install "$ROOT" --tarball "$TARBALL" @handijitcom/app-kit \
  @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/doc-template \
  @handijitcom/domain-party @handijitcom/formula @handijitcom/tr

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { isCommunicationError } from "@handijitcom/domain-communication";
import { createCommunicationService, migrateCommunicationSchema } from "@handijitcom/domain-communication/sqlite";
import { createMemoryTasks } from "@handijitcom/domain-communication/testing";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateCommunicationSchema(db);
const tasks = createMemoryTasks();
const service = createCommunicationService(createDataContext(db), {
  tasks,
  events: { "workorder.work_order.transitioned": { label: "İş emri durumu değişti", statuses: ["ready"] } },
});
const template = service.saveTemplate({
  code: "ready",
  channel: "sms",
  name: "Hazır",
  body: "Sayın {{recipient.name}}, {{job.no}} hazır.",
});
const trigger = service.saveTrigger({
  name: "Hazır",
  event: "workorder.work_order.transitioned",
  status: "ready",
  templateCode: "ready",
  channels: ["sms"],
});
const preview = service.previewTemplate(template.id, { job: { no: "IE-1" } }, { name: "Ali" });
const match = service.matchTriggers({ event: "workorder.work_order.transitioned", status: "ready" });
service.recordSatisfaction({ subjectType: "workorder.work_order", subjectId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71", score: 2 });
let refused;
try {
  service.getTemplate("yok");
} catch (error) {
  refused = error;
}
if (
  preview.text !== "Sayın Ali, IE-1 hazır." ||
  match.matched[0]?.id !== trigger.id ||
  tasks.opened.length !== 1 ||
  !isCommunicationError(refused) ||
  refused.details.reason !== "templateNotFound"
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
const { asCommunicationClient } = require("@handijitcom/domain-communication/testing");

if (
  new CommunicationError("x", "INVALID").name !== "CommunicationError" ||
  extractRequest("Tel 0532 123 45 67").fields.phone.value !== "+905321234567"
)
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
if (migrateCommunicationSchema(db).to !== COMMUNICATION_SCHEMA_VERSION) throw new Error("CJS: the sqlite entry is broken");
const service = createCommunicationService(createDataContext(db));
service.saveTemplate({ code: "promo", channel: "email", name: "Kış", subject: "Kış", body: "İndirim" });
asCommunicationClient(service)
  .listTemplates()
  .then((page) => {
    if (page.total !== 1) throw new Error("CJS: the sqlite and testing entries are broken");
    console.log("@handijitcom/domain-communication and its /sqlite, /testing entries: CJS OK");
  });
JS

node esm.mjs
node cjs.cjs
