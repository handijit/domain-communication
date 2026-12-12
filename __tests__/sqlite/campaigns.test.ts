import { describe, expect, test } from "vitest";

import { isCommunicationError } from "../../lib/index";
import type { CampaignId } from "../../lib/index";
import { NOW, setup } from "../support/communication";

const DAY = 86_400_000;

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return {
      code: String(error.details.reason ?? error.code),
      message: error.message,
      fields: Object.fromEntries(error.fields.map((f) => [f.field, f.message])),
    };
  }
  throw new Error("expected a refusal");
};

/** A setup with five contacts (one without a phone), a commercial SMS template and a list. */
const world = (options: Parameters<typeof setup>[0] = {}) => {
  const base = setup(options);
  for (const [name, phone] of [
    ["Ayşe", "05320000001"],
    ["Burak", "05320000002"],
    ["Cem", ""],
    ["Deniz", "05320000004"],
    ["Ece", "05320000005"],
  ] as const) {
    base.contact({ name, phone });
    if (phone !== "") base.consent(`+90${phone.slice(1)}`);
  }
  base.template({
    code: "kis",
    kind: "commercial",
    body: "Sayın {{recipient.name}}, {{oran}} indirim.",
  });
  const list = base.service.saveAudience({ name: "Herkes", source: "party" });
  return { ...base, list };
};

describe("campaigns", () => {
  test("a draft is saved, changed and listed; only a draft changes", () => {
    const { service, list } = world();
    const draft = service.saveCampaign({
      name: " Kış ",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 2,
      sendAfter: "09:30",
      data: { oran: "%20" },
      note: "  ",
    });
    expect(draft).toMatchObject({
      name: "Kış",
      status: "draft",
      channels: ["sms"],
      dailyCap: 2,
      sendAfter: "09:30",
      businessDaysOnly: false,
      data: { oran: "%20" },
      startedAt: null,
      finishedAt: null,
      ownerNode: expect.any(String),
      note: null,
      counts: { pending: 0, submitted: 0, skipped: 0 },
    });
    const changed = service.saveCampaign({
      id: draft.id,
      version: draft.version,
      name: "Kış",
      templateCode: "kis",
      audienceId: list.id,
      channels: ["sms", "email"],
      dailyCap: 3,
      businessDaysOnly: true,
    });
    expect(changed).toMatchObject({
      dailyCap: 3,
      businessDaysOnly: true,
      version: 2,
    });
    expect(service.listCampaigns().map((c) => c.id)).toEqual([draft.id]);
    expect(service.listCampaigns({ status: "running" })).toEqual([]);
    expect(service.campaignPlan(draft.id)).toEqual([
      { date: "2026-11-12", count: 3 },
      { date: "2026-11-13", count: 2 },
    ]);
    service.startCampaign(draft.id, changed.version);
    expect(
      refusal(() =>
        service.saveCampaign({
          id: draft.id,
          version: 3,
          name: "x",
          templateCode: "kis",
          audienceId: list.id,
          dailyCap: 1,
        })
      ).code
    ).toBe("campaignNotDraft");
  });

  test("refuses a campaign of an unknown template or list", () => {
    const { service, list } = world();
    expect(
      refusal(() =>
        service.saveCampaign({
          name: "x",
          templateCode: "yok",
          audienceId: list.id,
          dailyCap: 1,
        })
      ).fields
    ).toEqual({ templateCode: "Şablon bulunamadı." });
    expect(
      refusal(() =>
        service.saveCampaign({
          name: "x",
          templateCode: "kis",
          audienceId: "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71" as never,
          dailyCap: 1,
        })
      ).code
    ).toBe("audienceNotFound");
    expect(refusal(() => service.getCampaign("z" as CampaignId)).code).toBe(
      "campaignNotFound"
    );
  });

  test("sends a capacity's worth a day in name order; a skipped person does not use it", () => {
    const { service, list, consent, setNow, events, outbox } = world();
    for (const phone of ["+905320000001", "+905320000002", "+905320000004"])
      consent(phone);
    const draft = service.saveCampaign({
      name: "Kış",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 2,
      data: { oran: "%20" },
    });
    const started = service.startCampaign(draft.id, draft.version);
    expect(started).toMatchObject({
      status: "running",
      counts: { pending: 5, submitted: 0, skipped: 0 },
    });
    expect(started.ownerNode).not.toBeNull();
    expect(service.campaignPlan(draft.id)).toEqual([
      { date: "2026-11-12", count: 2 },
      { date: "2026-11-13", count: 2 },
      { date: "2026-11-14", count: 1 },
    ]);
    const first = service.runCampaigns();
    expect(first).toEqual({
      campaigns: [draft.id],
      submitted: 2,
      skipped: 0,
      finished: [],
      held: [],
      problems: [],
    });
    expect(service.runCampaigns()).toEqual({
      campaigns: [],
      submitted: 0,
      skipped: 0,
      finished: [],
      held: [],
      problems: [],
    });
    setNow(NOW + DAY);
    // Cem has no phone: skipped without using the day's capacity; Deniz and Ece go.
    expect(service.runCampaigns()).toEqual({
      campaigns: [draft.id],
      submitted: 2,
      skipped: 1,
      finished: [draft.id],
      held: [],
      problems: [],
    });
    expect(service.getCampaign(draft.id)).toMatchObject({
      status: "done",
      counts: { pending: 0, submitted: 4, skipped: 1 },
    });
    expect(events).toContainEqual({
      type: "campaign-finished",
      campaignId: draft.id,
    });
    const recipients = service.campaignRecipients(draft.id);
    expect(recipients.total).toBe(5);
    expect(
      recipients.rows.map((r) => [r.sequence, r.name, r.status, r.submittedOn])
    ).toEqual([
      [1, "Ayşe", "submitted", "2026-11-12"],
      [2, "Burak", "submitted", "2026-11-12"],
      [3, "Cem", "skipped", null],
      [4, "Deniz", "submitted", "2026-11-13"],
      [5, "Ece", "submitted", "2026-11-13"],
    ]);
    expect(recipients.rows[2]?.reason).toBe("Cem için SMS adresi yok.");
    expect(
      service.campaignRecipients(draft.id, { status: "skipped", limit: 1 })
        .total
    ).toBe(1);
    const ece = outbox.message(recipients.rows[4]?.sendId as never);
    expect(ece).toMatchObject({
      status: "queued",
      campaignId: draft.id,
      to: "+905320000005",
    });
    expect(service.campaignPlan(draft.id)).toEqual([]);
  });

  test("waits for its time of day and skips non-business days when asked", () => {
    const { service, list, setNow } = world();
    const draft = service.saveCampaign({
      name: "Hafta içi",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 10,
      sendAfter: "11:00",
      businessDaysOnly: true,
      data: { oran: "%5" },
    });
    service.startCampaign(draft.id, draft.version);
    expect(service.runCampaigns().submitted).toBe(0);
    // Saturday 14 November, noon.
    setNow(Date.parse("2026-11-14T09:00:00.000Z"));
    expect(service.campaignPlan(draft.id)).toEqual([
      { date: "2026-11-16", count: 5 },
    ]);
    expect(service.runCampaigns().submitted).toBe(0);
    setNow(Date.parse("2026-11-16T09:00:00.000Z"));
    expect(service.runCampaigns()).toMatchObject({ submitted: 4, skipped: 1 });
  });

  test("pauses, resumes and cancels; a cancelled campaign never sends again", () => {
    const { service, list } = world();
    const draft = service.saveCampaign({
      name: "K",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 1,
      data: { oran: "%1" },
    });
    let campaign = service.startCampaign(draft.id, draft.version);
    campaign = service.pauseCampaign(campaign.id, campaign.version);
    expect(campaign.status).toBe("paused");
    expect(service.runCampaigns().submitted).toBe(0);
    expect(
      refusal(() => service.startCampaign(campaign.id, campaign.version)).code
    ).toBe("campaignNotDraft");
    campaign = service.resumeCampaign(campaign.id, campaign.version);
    expect(service.runCampaigns().submitted).toBe(1);
    campaign = service.cancelCampaign(
      campaign.id,
      service.getCampaign(campaign.id).version
    );
    expect(campaign).toMatchObject({
      status: "cancelled",
      finishedAt: expect.any(String),
    });
    expect(service.runCampaigns().submitted).toBe(0);
    expect(service.campaignPlan(campaign.id)).toEqual([]);
    expect(
      refusal(() => service.pauseCampaign(campaign.id, campaign.version))
    ).toMatchObject({
      code: "campaignState",
      message: "Kampanya “İptal edildi” durumundayken bu yapılamaz.",
    });
  });

  test("a list that selects nobody cannot start", () => {
    const { service, template } = setup({
      audienceSources: { bos: { label: "Boş", resolve: () => [] } },
    });
    template();
    const list = service.saveAudience({ name: "Boş", source: "bos" });
    const draft = service.saveCampaign({
      name: "K",
      templateCode: "ready",
      audienceId: list.id,
      dailyCap: 1,
    });
    expect(
      refusal(() => service.startCampaign(draft.id, draft.version)).code
    ).toBe("audienceEmpty");
  });

  test("another installation's campaign is shown but never sent here", () => {
    const { service, list, db } = world();
    const draft = service.saveCampaign({
      name: "K",
      templateCode: "kis",
      audienceId: list.id,
      dailyCap: 5,
      data: { oran: "%1" },
    });
    service.startCampaign(draft.id, draft.version);
    db.prepare(
      "UPDATE communication_campaign SET owner_node = 'baska' WHERE id = ?"
    ).run(draft.id);
    expect(service.runCampaigns().submitted).toBe(0);
    expect(service.getCampaign(draft.id).counts.pending).toBe(5);
  });

  test("a recipient without a party keeps the addresses it had when the campaign started", () => {
    const { service, template, consent } = setup({
      audienceSources: {
        dis: {
          label: "Dış liste",
          resolve: () => [
            { name: "Misafir", phone: "+905325555555", data: { kod: "M1" } },
          ],
        },
      },
    });
    template({ code: "davet", body: "{{recipient.name}} ({{recipient.kod}})" });
    consent("+905325555555");
    const list = service.saveAudience({ name: "Dış", source: "dis" });
    const draft = service.saveCampaign({
      name: "Davet",
      templateCode: "davet",
      audienceId: list.id,
      dailyCap: 5,
    });
    service.startCampaign(draft.id, draft.version);
    expect(service.runCampaigns().submitted).toBe(1);
    const [row] = service.campaignRecipients(draft.id).rows;
    expect(row).toMatchObject({
      partyType: null,
      partyId: null,
      phone: "+905325555555",
      email: null,
    });
  });
});
