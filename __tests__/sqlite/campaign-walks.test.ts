import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { Channel, Template, TemplateInput } from "../../lib/index";
import { NOW, setup } from "../support/communication";

// Random walks over a running campaign while its templates change here (through the service,
// guarded) and on another installation (rows written as a sync package writes them), days pass,
// runs come, and someone pauses and resumes. Whatever the order, nobody on the list is lost to
// a template gap and nobody gets the message twice. A seed walks the same steps every time.

const DAY = 86_400_000;
const STEPS = 60;
const SEEDS = Array.from({ length: 24 }, (_, index) => index + 1);

/** A small seeded generator (mulberry32). */
const generator = (seed: number) => {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
  return <T>(items: readonly T[]): T =>
    items[Math.floor(next() * items.length)] as T;
};

type Change = "off" | "on" | "code" | "locale" | "channel" | "remove";

/** What a change does to a template's fields. */
const patchFor = (
  template: Template,
  change: Exclude<Change, "remove">
): Partial<TemplateInput> => {
  if (change === "off") return { isActive: false };
  if (change === "on") return { isActive: true };
  if (change === "code")
    return { code: template.code === "kis" ? "baska" : "kis" };
  if (change === "locale")
    return { locale: template.locale === "tr" ? "en" : "tr" };
  const channel: Channel = template.channel === "sms" ? "email" : "sms";
  return { channel, subject: channel === "email" ? "Kış" : null };
};

const walk = (seed: number): void => {
  const pick = generator(seed);
  const world = setup();
  const { service, db, edit } = world;
  // Everyone has a phone and an e-mail and every template is informational: nobody can be left
  // out for a reason of their own, so a skipped recipient would be one lost to a template gap.
  ["Ayşe", "Burak", "Cem", "Deniz", "Ece", "Fatma"].forEach((name, index) =>
    world.contact({
      name,
      phone: `053200000${String(index + 10)}`,
      email: `kisi${String(index)}@ornek.com`,
    })
  );
  const body = "{{recipient.name}}, kış indirimi başladı.";
  world.template({ code: "kis", body });
  world.template({ code: "kis", channel: "email", subject: "Kış", body });
  const channels = pick<Channel[]>([
    ["sms"],
    ["email"],
    ["sms", "email"],
    ["email", "sms"],
  ]);
  const dailyCap = pick([1, 2, 3]);
  const list = service.saveAudience({ name: "Herkes", source: "party" });
  const draft = service.saveCampaign({
    name: "Kış",
    templateCode: "kis",
    audienceId: list.id,
    channels,
    dailyCap,
  });
  const id = service.startCampaign(draft.id, draft.version).id;
  let day = 0;

  /** Whether everyone waiting has a template: an active Turkish `kis` on a campaign channel. */
  const covered = (): boolean =>
    db
      .prepare(
        `SELECT 1 FROM communication_template WHERE code = 'kis' AND locale = 'tr' AND is_active = 1
           AND deleted_at IS NULL AND channel IN (${channels.map(() => "?").join(", ")})`
      )
      .get(...channels) !== undefined;
  const today = (): string =>
    new Date(NOW + day * DAY).toISOString().slice(0, 10);
  const sentToday = (): number =>
    (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM communication_campaign_recipient WHERE campaign_id = ? AND submitted_on = ?"
        )
        .get(id, today()) as { n: number }
    ).n;
  const templates = (): Template[] => [
    ...service.listTemplates({ code: "kis" }).rows,
    ...service.listTemplates({ code: "baska" }).rows,
  ];

  /** Writes a template's row as a package from another installation would (no guard there). */
  const arrives = (template: Template, change: Change): void => {
    try {
      if (change === "remove") {
        db.prepare(
          "UPDATE communication_template SET deleted_at = ?, version = version + 1 WHERE id = ?"
        ).run(new Date(world.now()).toISOString(), template.id);
        return;
      }
      const next = { ...template, ...patchFor(template, change) };
      db.prepare(
        `UPDATE communication_template SET code = ?, channel = ?, locale = ?, subject = ?,
           is_active = ?, variant_key = ?, version = version + 1 WHERE id = ?`
      ).run(
        next.code,
        next.channel,
        next.locale,
        next.subject ?? null,
        next.isActive === false ? 0 : 1,
        `${String(next.code)}:${String(next.channel)}:${String(next.locale)}`,
        template.id
      );
    } catch (error) {
      // Another live template already has that code, channel and language: sync would rename
      // one (data contract §11.5); the walk leaves it out.
      if (!String(error).includes("UNIQUE")) throw error;
    }
  };

  /** Changes a template here, through the service: the guard may refuse it. */
  const changeHere = (template: Template, change: Change): void => {
    const wasCovered = covered();
    const status = service.getCampaign(id).status;
    try {
      if (change === "remove")
        service.removeTemplate(template.id, template.version);
      else edit(template, patchFor(template, change));
    } catch (error) {
      if (
        !isCommunicationError(error) ||
        !["templateInUse", "duplicateTemplate"].includes(
          String(error.details.reason)
        )
      )
        throw error;
      // A refused change writes nothing.
      expect(service.getTemplate(template.id)).toEqual(template);
    }
    // The guard never takes their template from the people of an unfinished campaign.
    if (wasCovered && (status === "running" || status === "paused"))
      expect(covered()).toBe(true);
  };

  const run = (): void => {
    const before = service.getCampaign(id);
    const room = dailyCap - sentToday();
    const result = service.runCampaigns();
    if (before.status !== "running" || before.counts.pending === 0 || room <= 0)
      expect(result).toEqual({
        campaigns: [],
        submitted: 0,
        skipped: 0,
        finished: [],
        held: [],
        problems: [],
      });
    else if (covered()) {
      expect(result.held).toEqual([]);
      expect(result.submitted).toBe(Math.min(room, before.counts.pending));
    } else {
      // The first one waiting has no template: the campaign waits there, nobody is touched.
      expect(result).toMatchObject({
        campaigns: [],
        submitted: 0,
        skipped: 0,
        finished: [],
        held: [id],
        problems: [{ campaignId: id, reason: "no-template" }],
      });
    }
  };

  const pauseOrResume = (): void => {
    const campaign = service.getCampaign(id);
    if (campaign.status === "running")
      service.pauseCampaign(id, campaign.version);
    else if (campaign.status === "paused") {
      if (covered())
        expect(service.resumeCampaign(id, campaign.version).status).toBe(
          "running"
        );
      else
        expect(() => service.resumeCampaign(id, campaign.version)).toThrow(
          expect.objectContaining({
            details: expect.objectContaining({ reason: "templateMissing" }),
          })
        );
    }
  };

  const check = (): void => {
    const campaign = service.getCampaign(id);
    expect(campaign.counts.skipped).toBe(0);
    expect(campaign.status === "done").toBe(campaign.counts.pending === 0);
    const sends = db
      .prepare(
        "SELECT COUNT(*) AS n, COUNT(DISTINCT idempotency_key) AS keys FROM communication_send WHERE campaign_id = ?"
      )
      .get(id) as { n: number; keys: number };
    expect(sends).toEqual({
      n: campaign.counts.submitted,
      keys: campaign.counts.submitted,
    });
  };

  const changes: Change[] = [
    "off",
    "on",
    "code",
    "locale",
    "channel",
    "remove",
  ];
  for (let step = 0; step < STEPS; step += 1) {
    const action = pick([
      "run",
      "run",
      "day",
      "here",
      "here",
      "there",
      "there",
      "pause",
      "add",
    ] as const);
    const live = templates();
    if (action === "run") run();
    else if (action === "day") {
      day += 1;
      world.setNow(NOW + day * DAY);
    } else if (action === "pause") pauseOrResume();
    else if (action === "add") {
      const channel = pick<Channel>(["sms", "email"]);
      const locale = pick(["tr", "en"]);
      if (
        !live.some(
          (t) =>
            t.code === "kis" && t.channel === channel && t.locale === locale
        )
      )
        world.template({
          code: "kis",
          channel,
          locale,
          body,
          ...(channel === "email" ? { subject: "Kış" } : {}),
        });
    } else if (live.length > 0) {
      const template = pick(live);
      const change = pick(changes);
      if (action === "here") changeHere(template, change);
      else arrives(template, change);
    }
    check();
  }

  // Whatever happened, everyone gets the message once there is a template again.
  if (!covered()) {
    const [channel] = channels as [Channel];
    const off = templates().find(
      (t) => t.code === "kis" && t.channel === channel && t.locale === "tr"
    );
    if (off === undefined)
      world.template({
        code: "kis",
        channel,
        body,
        ...(channel === "email" ? { subject: "Kış" } : {}),
      });
    else edit(off, { isActive: true });
  }
  const paused = service.getCampaign(id);
  if (paused.status === "paused") service.resumeCampaign(id, paused.version);
  for (let rest = 0; rest < 8 && service.getCampaign(id).status !== "done";) {
    rest += 1;
    day += 1;
    world.setNow(NOW + day * DAY);
    run();
    check();
  }
  expect(service.getCampaign(id)).toMatchObject({
    status: "done",
    counts: { pending: 0, submitted: 6, skipped: 0 },
  });
};

describe("campaign walks", () => {
  test.each(SEEDS)(
    "walk %i: nobody is lost to a template gap and nobody gets the message twice",
    (seed) => {
      walk(seed);
    },
    60_000
  );
});
