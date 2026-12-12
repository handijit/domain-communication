import { describe, expect, test } from "vitest";

import { COMMUNICATION_TEXTS, isCommunicationError } from "../../lib/index";
import type { CampaignId, SendId, SendOutcome } from "../../lib/index";
import { createCommunicationService } from "../../lib/sqlite";
import type { CommunicationServiceOptions } from "../../lib/sqlite";
import {
  asCommunicationClient,
  createFakeSender,
  createMemoryConsent,
  createMemoryTasks,
} from "../../lib/testing";
import { NOW, setup } from "../support/communication";

const INACTIVE = COMMUNICATION_TEXTS.outbox.addonInactive;

const submitted = (outcome: SendOutcome | undefined) => {
  if (outcome?.status !== "submitted") throw new Error(JSON.stringify(outcome));
  return outcome;
};

const reasonOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return String(error.details.reason);
  }
  throw new Error("expected a refusal");
};

/** A setup with an informational and a commercial SMS template. */
const world = (options: Parameters<typeof setup>[0] = {}) => {
  const base = setup(options);
  base.template({ body: "Sayın {{recipient.name}}, işiniz hazır." });
  base.template({ code: "promo", kind: "commercial", body: "Kış indirimi." });
  const queue = (key: string, phone = "05321234567", code = "ready") =>
    submitted(
      base.service.send({
        templateCode: code,
        recipients: [{ name: "Ali", phone }],
        idempotencyKey: key,
      })[0]
    ).send;
  return { ...base, queue };
};

describe("the outbox without the message add-on", () => {
  test("keeps every message queued, says the add-on is not active and refuses nothing", async () => {
    const { service, queue } = world();
    const first = queue("a");
    const second = queue("b", "05329999999");
    const page = service.listOutbox();
    expect(page).toMatchObject({
      total: 2,
      senderActive: false,
      notice: INACTIVE,
    });
    expect(page.rows.map((row) => row.id)).toEqual([second.id, first.id]);
    expect(first).toMatchObject({
      status: "queued",
      to: "+905321234567",
      text: "Sayın Ali, işiniz hazır.",
      statusDetail: null,
      sentAt: null,
      providerRef: null,
    });
    expect(await service.dispatchOutbox()).toEqual({
      senderActive: false,
      notice: INACTIVE,
      sent: 0,
      failed: 0,
      expired: 0,
      noConsent: 0,
      busy: false,
    });
    expect(service.listOutbox({ status: "queued" }).total).toBe(2);
  });

  test("S16: a hundred people listed, thirty without consent; the campaign queues only the seventy, a day's capacity at a time", () => {
    const { service, contact, consent, template } = setup();
    template({ code: "season", kind: "commercial", body: "Bakım zamanı." });
    for (let index = 0; index < 100; index += 1) {
      const phone = `0532${String(1_000_000 + index).padStart(7, "0")}`;
      contact({ name: `Kişi ${String(index).padStart(3, "0")}`, phone });
      if (index % 10 >= 3) consent(`+90${phone.slice(1)}`);
    }
    const list = service.saveAudience({
      name: "Bakımı gelenler",
      source: "party",
    });
    expect(service.audienceMembers(list.id).total).toBe(100);
    const draft = service.saveCampaign({
      name: "Bakım",
      templateCode: "season",
      audienceId: list.id,
      dailyCap: 40,
    });
    service.startCampaign(draft.id, draft.version);
    const first = service.runCampaigns();
    expect(first).toMatchObject({ submitted: 40, held: [] });
    expect(
      service.campaignRecipients(draft.id, { status: "skipped" }).rows[0]
        ?.reason
    ).toBe(
      "Kişi 000 kişisinin SMS için ticari ileti izni yok; ticari ileti kuyruğa alınmadı."
    );
    const counts = service.getCampaign(draft.id).counts;
    expect(counts.submitted + counts.skipped + counts.pending).toBe(100);
    expect(service.listOutbox({ campaignId: draft.id }).total).toBe(40);
    expect(service.listOutbox({ campaignId: draft.id }).notice).toBe(INACTIVE);
  });
});

describe("the outbox with the message add-on", () => {
  test("hands the queued messages to the sender, oldest first, and records its answers", async () => {
    let call = 0;
    const sender = createFakeSender({
      answer: () => {
        call += 1;
        return call === 2
          ? { status: "failed", reason: "numara kapalı" }
          : { status: "sent" };
      },
    });
    const { service, queue, events } = world({ sender });
    const ok = queue("a");
    const bad = queue("b", "05329999999");
    const late = submitted(
      service.send({
        templateCode: "ready",
        recipients: [{ name: "Ali", phone: "05321111111" }],
        idempotencyKey: "c",
        validHours: 1,
      })[0]
    ).send;
    expect(events.map((event) => event.type)).toEqual([
      "queued",
      "queued",
      "queued",
    ]);
    expect(service.listOutbox()).toMatchObject({
      senderActive: true,
      notice: null,
    });
    const result = await service.dispatchOutbox({ limit: 2 });
    expect(result).toEqual({
      senderActive: true,
      notice: null,
      sent: 1,
      failed: 1,
      expired: 0,
      noConsent: 0,
      busy: false,
    });
    expect(sender.sent.map((message) => message.id)).toEqual([ok.id, bad.id]);
    expect(sender.last()).toMatchObject({
      channel: "sms",
      to: "+905329999999",
      commercial: false,
      whatsapp: null,
      idempotencyKey: bad.idempotencyKey,
    });
    expect(service.getMessage(ok.id)).toMatchObject({
      status: "sent",
      providerRef: null,
      sentAt: expect.any(String),
    });
    expect(service.getMessage(bad.id)).toMatchObject({
      status: "failed",
      statusDetail: "Mesaj eklentisi mesajı gönderemedi: numara kapalı",
    });
    expect(service.getMessage(late.id).status).toBe("queued");
    expect(await service.dispatchOutbox({ limit: 0 })).toMatchObject({
      sent: 1,
    });
  });

  test("an expired message and a commercial one whose consent was withdrawn do not go", async () => {
    const sender = createFakeSender({ async: true });
    const { service, queue, consent, consents, setNow } = world({ sender });
    consent("+905321234567");
    const promo = queue("p", "05321234567", "promo");
    const late = submitted(
      service.send({
        templateCode: "ready",
        recipients: [{ name: "Ali", phone: "05321111111" }],
        idempotencyKey: "l",
        validHours: 1,
      })[0]
    ).send;
    consents.granted.clear();
    setNow(NOW + 2 * 3_600_000);
    expect(await service.dispatchOutbox()).toMatchObject({
      sent: 0,
      expired: 1,
      noConsent: 1,
    });
    expect(service.getMessage(promo.id)).toMatchObject({
      status: "no_consent",
      statusDetail: "Ticari ileti izni geri alındığı için gönderilmedi.",
    });
    expect(service.getMessage(late.id)).toMatchObject({
      status: "expired",
      statusDetail: "Geçerlilik süresi dolduğu için gönderilmedi.",
    });
    expect(sender.sent).toEqual([]);
    expect(consents.asked.at(-1)).toEqual({
      channel: "sms",
      to: "+905321234567",
      recipientType: "BIREYSEL",
      partyType: null,
      partyId: null,
    });
  });

  test("a sender that throws or answers wrongly fails the message; a second dispatch meanwhile is busy", async () => {
    let release: () => void = () => undefined;
    const answers: unknown[] = [
      new Error("ağ yok"),
      { status: "acaip" },
      null,
      { status: "sent", providerRef: "p-1" },
    ];
    const sender = {
      send: () => {
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        if (answers.length === 0)
          return new Promise<never>((resolve) => {
            release = () => resolve(answer as never);
          });
        return answer as never;
      },
    };
    const { service, queue } = world({ sender });
    const ids = ["a", "b", "c", "d"].map(
      (key, index) => queue(key, `0532111111${index}`).id
    );
    const running = service.dispatchOutbox();
    // The last message is with the sender: another dispatch does nothing and it cannot be cancelled.
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await service.dispatchOutbox()).toMatchObject({
      busy: true,
      sent: 0,
    });
    const inFlight = service.getMessage(ids[3] as SendId);
    expect(
      reasonOf(() => service.cancelMessage(inFlight.id, inFlight.version))
    ).toBe("messageNotQueued");
    release();
    expect(await running).toMatchObject({ sent: 1, failed: 3, busy: false });
    expect(ids.map((id) => service.getMessage(id).statusDetail)).toEqual([
      "Mesaj eklentisi mesajı gönderemedi: ağ yok",
      "Mesaj eklentisi mesajı gönderemedi: acaip",
      "Mesaj eklentisi mesajı gönderemedi: undefined",
      null,
    ]);
    expect(service.getMessage(ids[3] as SendId).providerRef).toBe("p-1");
  });

  test("a message cancelled while another goes is not sent; a failure leaves a cancelled one as it is", async () => {
    let release: () => void = () => undefined;
    const holder: { cancel?: () => void } = {};
    const sender = {
      send: () =>
        new Promise<{ status: "failed"; reason: string }>((resolve) => {
          release = () => resolve({ status: "failed", reason: "x" });
          holder.cancel?.();
        }),
    };
    const { service, queue } = world({ sender });
    const first = queue("a");
    const second = queue("b", "05329999999");
    holder.cancel = () => {
      holder.cancel = undefined;
      const current = service.getMessage(second.id);
      service.cancelMessage(current.id, current.version);
    };
    const running = service.dispatchOutbox();
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    expect(await running).toMatchObject({ failed: 1, sent: 0 });
    expect(service.getMessage(first.id).status).toBe("failed");
    expect(service.getMessage(second.id)).toMatchObject({
      status: "cancelled",
      statusDetail: "Kullanıcı iptal etti.",
    });
  });
});

describe("cancelling and reading the outbox", () => {
  test("cancels a queued message only, on its owner, under its version", () => {
    const { service, queue, db } = world();
    const message = queue("a");
    expect(() =>
      service.cancelMessage(message.id, message.version + 1)
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    const cancelled = service.cancelMessage(message.id, message.version);
    expect(cancelled).toMatchObject({
      status: "cancelled",
      version: message.version + 1,
    });
    expect(
      reasonOf(() => service.cancelMessage(message.id, cancelled.version))
    ).toBe("messageNotQueued");
    const other = queue("b");
    db.prepare(
      "UPDATE communication_send SET owner_node = 'baska' WHERE id = ?"
    ).run(other.id);
    expect(reasonOf(() => service.cancelMessage(other.id, other.version))).toBe(
      "messageNotOwner"
    );
    expect(
      reasonOf(() =>
        service.getMessage("0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c00" as SendId)
      )
    ).toBe("messageNotFound");
  });

  test("lists by state, party, record and campaign, a page at a time", () => {
    const { service, contact } = world();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    service.send({
      templateCode: "ready",
      recipients: [
        { partyType: "party.contact", partyId: ali.id },
        { name: "Veli", phone: "05329999999" },
      ],
      sourceType: "workorder.work_order",
      sourceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
      idempotencyKey: "x",
    });
    expect(
      service.listOutbox({ partyType: "party.contact", partyId: ali.id }).total
    ).toBe(1);
    expect(
      service.listOutbox({
        sourceType: "workorder.work_order",
        sourceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71",
      }).total
    ).toBe(2);
    expect(service.listOutbox({ limit: 1, offset: 1 }).rows).toHaveLength(1);
    expect(service.listOutbox({ status: "sent" }).total).toBe(0);
    expect(
      service.listOutbox({
        campaignId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71" as CampaignId,
      }).total
    ).toBe(0);
  });
});

describe("campaigns over the outbox", () => {
  const campaignWorld = () => {
    const base = setup();
    base.template({ code: "promo", kind: "commercial", body: "Kış" });
    base.contact({ name: "Ayşe", phone: "05320000001" });
    base.contact({ name: "Burak", phone: "05320000002" });
    base.consent("+905320000001");
    base.consent("+905320000002");
    const list = base.service.saveAudience({ name: "Herkes", source: "party" });
    const draft = base.service.saveCampaign({
      name: "Kış",
      templateCode: "promo",
      audienceId: list.id,
      dailyCap: 1,
    });
    return { ...base, draft };
  };

  test("a run moves the campaign's version: a screen that read it before must read it again", () => {
    const { service, draft } = campaignWorld();
    const started = service.startCampaign(draft.id, draft.version);
    service.runCampaigns();
    expect(() => service.pauseCampaign(draft.id, started.version)).toThrow(
      expect.objectContaining({ code: "VERSION_CONFLICT" })
    );
    const fresh = service.getCampaign(draft.id);
    expect(service.pauseCampaign(draft.id, fresh.version).status).toBe(
      "paused"
    );
  });

  test("a sender's line missing refuses the start and the resume", () => {
    const { service, draft, data } = campaignWorld();
    const started = service.startCampaign(draft.id, draft.version);
    const paused = service.pauseCampaign(draft.id, started.version);
    const bare = createCommunicationService(data, {
      consent: createMemoryConsent(),
    });
    expect(reasonOf(() => bare.resumeCampaign(draft.id, paused.version))).toBe(
      "senderMissing"
    );
  });

  test("adopting a campaign takes over its waiting recipients and its queued messages", () => {
    const base = setup({
      renewal: () => ({
        origin: "restored",
        previousNodeId: "eski-kurulum",
        previousNodeRetired: true,
        fullImageApplied: true,
      }),
    });
    const { service, template, contact, consent, db, data } = base;
    template({ code: "promo", kind: "commercial", body: "Kış" });
    for (const [name, phone] of [
      ["Ayşe", "05320000001"],
      ["Burak", "05320000002"],
    ] as const) {
      contact({ name, phone });
      consent(`+90${phone.slice(1)}`);
    }
    const list = service.saveAudience({ name: "Herkes", source: "party" });
    const draft = service.saveCampaign({
      name: "Kış",
      templateCode: "promo",
      audienceId: list.id,
      dailyCap: 1,
    });
    service.startCampaign(draft.id, draft.version);
    service.runCampaigns();
    for (const table of [
      "communication_campaign",
      "communication_campaign_recipient",
      "communication_send",
    ])
      db.prepare(`UPDATE ${table} SET owner_node = 'eski-kurulum'`).run();
    const old = service.getCampaign(draft.id);
    expect(reasonOf(() => service.pauseCampaign(draft.id, old.version))).toBe(
      "campaignNotOwner"
    );
    const adopted = service.adoptCampaign(draft.id, old.version);
    expect(adopted).toMatchObject({ status: "paused", ownerNode: data.nodeId });
    expect(adopted.version).toBe(old.version + 2);
    expect(service.listOutbox().rows.map((row) => row.ownerNode)).toEqual([
      data.nodeId,
    ]);
    expect(
      db
        .prepare(
          "SELECT owner_node FROM communication_campaign_recipient WHERE status = 'pending'"
        )
        .all()
    ).toEqual([{ owner_node: data.nodeId }]);
    expect(service.adoptCampaign(draft.id, adopted.version)).toEqual(adopted);
  });

  test("adoption is refused without the renewal port and for anything but a retired, fully synced restore", () => {
    const refusals = (
      renewal: CommunicationServiceOptions["renewal"]
    ): string => {
      const base = setup(renewal === undefined ? {} : { renewal });
      base.template({ code: "promo", body: "Kış" });
      base.contact({ name: "Ayşe", phone: "05320000001" });
      const list = base.service.saveAudience({
        name: "Herkes",
        source: "party",
      });
      const draft = base.service.saveCampaign({
        name: "Kış",
        templateCode: "promo",
        audienceId: list.id,
        dailyCap: 1,
      });
      base.db
        .prepare("UPDATE communication_campaign SET owner_node = 'eski'")
        .run();
      return reasonOf(() =>
        base.service.adoptCampaign(draft.id, draft.version)
      );
    };
    const renewal = {
      origin: "restored" as const,
      previousNodeId: "eski",
      previousNodeRetired: true,
      fullImageApplied: true,
    };
    expect(refusals(undefined)).toBe("campaignAdoptUnsupported");
    expect(refusals(() => null)).toBe("campaignNotAdoptable");
    expect(refusals(() => ({ ...renewal, origin: "branch_copy" }))).toBe(
      "campaignNotAdoptable"
    );
    expect(refusals(() => ({ ...renewal, previousNodeId: "baska" }))).toBe(
      "campaignNotAdoptable"
    );
    expect(refusals(() => ({ ...renewal, previousNodeRetired: false }))).toBe(
      "campaignPreviousNodeLive"
    );
    expect(refusals(() => ({ ...renewal, fullImageApplied: false }))).toBe(
      "campaignAdoptTooEarly"
    );
    const done = setup({ renewal: () => renewal });
    done.template({ code: "promo", body: "Kış" });
    done.contact({ name: "Ayşe", phone: "05320000001" });
    const list = done.service.saveAudience({ name: "Herkes", source: "party" });
    const draft = done.service.saveCampaign({
      name: "Kış",
      templateCode: "promo",
      audienceId: list.id,
      dailyCap: 1,
    });
    const cancelled = done.service.cancelCampaign(draft.id, draft.version);
    done.db
      .prepare("UPDATE communication_campaign SET owner_node = 'eski'")
      .run();
    expect(
      reasonOf(() => done.service.adoptCampaign(draft.id, cancelled.version))
    ).toBe("campaignState");
    expect(done.service.getCampaign(draft.id).status).toBe("cancelled");
  });
});

describe("the testing entry", () => {
  test("the fake sender answers what it is told; the client goes through the bridge", async () => {
    const told = createFakeSender({
      answer: { status: "failed", reason: "x" },
    });
    const { service, queue } = world({ sender: told });
    queue("a");
    const client = asCommunicationClient(service);
    expect(await client.dispatchOutbox()).toMatchObject({ failed: 1 });
    expect(told.last()?.to).toBe("+905321234567");
    const readOnly = asCommunicationClient(service, { readOnly: () => true });
    await expect(readOnly.dispatchOutbox()).rejects.toMatchObject({
      code: "READ_ONLY",
    });
    const plain = createFakeSender();
    expect(await plain.send({} as never)).toEqual({
      status: "sent",
      providerRef: "fake-1",
    });
    expect(createMemoryTasks().open({} as never)?.type).toBe("reminder.task");
  });
});
