import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { isCommunicationError, TIME_SENSITIVE_HOURS } from "../../lib/index";
import type {
  RecipientInput,
  SendOutcome,
  TemplateSubject,
} from "../../lib/index";
import {
  createCommunicationService,
  migrateCommunicationSchema,
} from "../../lib/sqlite";
import { EVENTS, NOW, setup, WORK_ORDER } from "../support/communication";

// The engines' wave 1 requests through the service: a trigger's stage (servis E14), a
// template's subject and its variables, the 24-hour validity of a time-sensitive message
// (üye G16), a campaign in region order that keeps an address to one day (servis E14).

const DAY = 86_400_000;
const HOUR = 3_600_000;

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (!isCommunicationError(error)) throw error;
    return {
      code: String(error.details.reason ?? error.code),
      fields: Object.fromEntries(error.fields.map((f) => [f.field, f.message])),
    };
  }
  throw new Error("expected a refusal");
};

const submitted = (outcome: SendOutcome | undefined) => {
  if (outcome?.status !== "submitted")
    throw new Error(`expected a submitted outcome, got ${outcome?.status}`);
  return outcome;
};

describe("a trigger's stage", () => {
  const events = {
    ...EVENTS,
    "workorder.work_order.transitioned": {
      label: "İş emri geçişi",
      subjectType: "workorder.work_order",
      statuses: ["open", "complete"],
      stages: ["diagnosis", "repair"],
    },
  } as const;

  test("a trigger of a stage sends only when the event carries that stage", () => {
    const { service, contact, template } = setup({ events });
    const ali = contact({ name: "Ali", phone: "05321234567" });
    template({ code: "teshis", body: "Cihazınız teşhiste." });
    template({ code: "durum", body: "İşinizin durumu değişti." });
    const staged = service.saveTrigger({
      name: "Teşhis aşaması",
      event: "workorder.work_order.transitioned",
      status: "open",
      stage: " diagnosis ",
      templateCode: "teshis",
      channels: ["sms"],
    });
    expect(staged.stage).toBe("diagnosis");
    expect(service.getTrigger(staged.id)).toMatchObject({
      status: "open",
      stage: "diagnosis",
    });
    const any = service.saveTrigger({
      name: "Her geçiş",
      event: "workorder.work_order.transitioned",
      templateCode: "durum",
      channels: ["sms"],
    });
    expect(any.stage).toBeNull();
    const fire = (key: string, status: string, stage?: string | null) =>
      service.fire({
        event: "workorder.work_order.transitioned",
        subjectType: "workorder.work_order",
        subjectId: WORK_ORDER,
        status,
        ...(stage === undefined ? {} : { stage }),
        eventKey: key,
        recipients: [{ partyType: "party.contact", partyId: ali.id }],
      });
    expect(fire("g1", "open", "diagnosis").matched).toEqual([
      any.id,
      staged.id,
    ]);
    expect(fire("g2", "open", "repair").matched).toEqual([any.id]);
    expect(fire("g3", "open").matched).toEqual([any.id]);
    expect(fire("g4", "complete", "diagnosis").matched).toEqual([any.id]);
    // The stage and the status together are what the trigger waits for.
    expect(fire("g5", "open", null).matched).toEqual([any.id]);
  });

  test("a stage the event does not declare is refused", () => {
    const { service, template } = setup({ events });
    template({ code: "teshis", body: "Teşhis" });
    expect(
      refusal(() =>
        service.saveTrigger({
          name: "Boya",
          event: "workorder.work_order.transitioned",
          stage: "paint",
          templateCode: "teshis",
          channels: ["sms"],
        })
      ).fields
    ).toEqual({ stage: "Bu olay “paint” aşamasını bilmiyor." });
  });
});

describe("a template's subject", () => {
  const subjects: Readonly<Record<string, TemplateSubject>> = {
    "shift.definition": {
      label: "Vardiya daveti",
      variables: {
        "vardiya.baslangic": { label: "Başlangıç", sample: "09:00" },
        "vardiya.rol": { label: "Görev", sample: "Kayıt masası" },
        "etkinlik.ad": { label: "Etkinlik" },
      },
    },
    "membership.match": {
      label: "Maç daveti",
      variables: {
        "mac.rakip": { label: "Rakip", sample: "Yıldızspor" },
        "mac.saat": { label: "Saat", sample: "14:00" },
        "mac.toplanma": { label: "Toplanma yeri", sample: "Kulüp binası" },
      },
    },
    "membership.meeting": {
      label: "Genel kurul çağrısı",
      variables: {
        "toplanti.tarih": { label: "Tarih", sample: "2026-12-05" },
        gundem: { label: "Gündem", sample: [{ madde: "Açılış" }] },
      },
    },
  };

  test("the editor lists the subjects in label order with their variables", () => {
    const { service } = setup({ subjects });
    expect(service.templateSubjects()).toEqual([
      {
        subjectType: "membership.meeting",
        label: "Genel kurul çağrısı",
        variables: [
          { name: "toplanti.tarih", label: "Tarih", sample: "2026-12-05" },
          { name: "gundem", label: "Gündem", sample: [{ madde: "Açılış" }] },
        ],
      },
      {
        subjectType: "membership.match",
        label: "Maç daveti",
        variables: [
          { name: "mac.rakip", label: "Rakip", sample: "Yıldızspor" },
          { name: "mac.saat", label: "Saat", sample: "14:00" },
          {
            name: "mac.toplanma",
            label: "Toplanma yeri",
            sample: "Kulüp binası",
          },
        ],
      },
      {
        subjectType: "shift.definition",
        label: "Vardiya daveti",
        variables: [
          { name: "vardiya.baslangic", label: "Başlangıç", sample: "09:00" },
          { name: "vardiya.rol", label: "Görev", sample: "Kayıt masası" },
          { name: "etkinlik.ad", label: "Etkinlik", sample: null },
        ],
      },
    ]);
    expect(setup().service.templateSubjects()).toEqual([]);
  });

  test("a subject's template reads its variables, is listed by subject and previews with samples", () => {
    const { service, template, contact } = setup({ subjects });
    const match = template({
      code: "mac_daveti",
      name: "Maç daveti",
      subjectType: "membership.match",
      body: "{{recipient.name}}: {{mac.rakip}} maçı {{mac.saat}}, toplanma {{mac.toplanma}}.",
      validHours: TIME_SENSITIVE_HOURS,
    });
    expect(match).toMatchObject({
      subjectType: "membership.match",
      validHours: 24,
      fields: ["recipient.name", "mac.rakip", "mac.saat", "mac.toplanma"],
    });
    const shift = template({
      code: "vardiya_daveti",
      name: "Vardiya daveti",
      subjectType: "shift.definition",
      body: "{{etkinlik.ad}} {{vardiya.baslangic}} {{vardiya.rol}}",
    });
    const plain = template();
    expect(plain.subjectType).toBeNull();
    expect(
      service
        .listTemplates({ subjectType: "membership.match" })
        .rows.map((row) => row.id)
    ).toEqual([match.id]);
    expect(
      service
        .listTemplates({ subjectType: "shift.definition" })
        .rows.map((row) => row.id)
    ).toEqual([shift.id]);
    expect(service.listTemplates().total).toBe(3);

    // The samples fill the preview; the data given goes over them.
    expect(service.previewTemplate(match.id).text).toBe(
      ": Yıldızspor maçı 14:00, toplanma Kulüp binası."
    );
    expect(
      service.previewTemplate(
        match.id,
        { mac: { rakip: "Güneşspor", saat: "16:30", toplanma: "Stat" } },
        { name: "Ece" }
      ).text
    ).toBe("Ece: Güneşspor maçı 16:30, toplanma Stat.");
    // A variable without a sample stays missing in the preview.
    expect(service.previewTemplate(shift.id).missing).toEqual(["etkinlik.ad"]);
    // A template without a subject previews with the data given only.
    expect(service.previewTemplate(plain.id).missing).toEqual(["job.no"]);

    // Sent for a match, the template reads the match's data.
    const veli = contact({ name: "Veli", phone: "05320000009" });
    const [outcome] = service.send({
      templateCode: "mac_daveti",
      recipients: [{ partyType: "party.contact", partyId: veli.id }],
      data: { mac: { rakip: "Kartal", saat: "11:00", toplanma: "Otogar" } },
      sourceType: "membership.match",
      sourceId: WORK_ORDER,
      idempotencyKey: "davet-1",
    });
    expect(submitted(outcome).send).toMatchObject({
      templateCode: "mac_daveti",
      sourceType: "membership.match",
    });
  });

  test("a variable the subject does not declare, or an unknown subject, is refused", () => {
    const { service, template } = setup({ subjects });
    expect(
      refusal(() =>
        template({
          code: "mac_daveti",
          subjectType: "membership.match",
          body: "{{mac.rakip}} {{vardiya.rol}}",
        })
      ).fields
    ).toEqual({
      body: "Bu konunun şablonunda olmayan değişkenler: vardiya.rol.",
    });
    expect(
      refusal(() =>
        template({ code: "x", subjectType: "membership.trip", body: "Yol" })
      ).fields
    ).toEqual({
      subjectType: "“membership.trip” konu türü bu programda tanımlı değil.",
    });
    // A change keeps the check: the saved subject's template cannot gain a foreign variable.
    const saved = template({
      code: "kurul",
      subjectType: "membership.meeting",
      body: "{{toplanti.tarih}} {{#each gundem as g}}{{g.madde}} {{/each}}",
    });
    expect(
      refusal(() =>
        service.saveTemplate({
          id: saved.id,
          version: saved.version,
          code: saved.code,
          channel: saved.channel,
          name: saved.name,
          kind: saved.kind,
          subjectType: saved.subjectType,
          body: "{{toplanti.yer}}",
        })
      ).fields
    ).toEqual({
      body: "Bu konunun şablonunda olmayan değişkenler: toplanti.yer.",
    });
  });

  test("a subject or a variable the program declares wrongly is a programmer's mistake", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateCommunicationSchema(db);
    const make = (given: Readonly<Record<string, TemplateSubject>>) => () =>
      createCommunicationService({ db } as never, { subjects: given });
    expect(make({ Mac: { label: "M", variables: {} } })).toThrow(TypeError);
    expect(
      make({
        "a.b": { label: "M", variables: { "recipient.name": { label: "A" } } },
      })
    ).toThrow(/recipient/);
    expect(
      make({
        "a.b": { label: "M", variables: { "mac..saat": { label: "S" } } },
      })
    ).toThrow(TypeError);
    expect(make(subjects)).not.toThrow();
  });
});

describe("a time-sensitive message's validity", () => {
  test("a send's hours override the template's and an instant overrides both", () => {
    const { service, template, outbox, contact } = setup();
    const ali = contact({ name: "Ali", phone: "05321234567" });
    template({
      code: "yola_cikti",
      body: "Ekibimiz yola çıktı.",
      validHours: 48,
    });
    const send = (key: string, extra: object) =>
      submitted(
        service.send({
          templateCode: "yola_cikti",
          recipients: [{ partyType: "party.contact", partyId: ali.id }],
          idempotencyKey: key,
          ...extra,
        })[0]
      );
    // To the second: the file's clock moves a millisecond with each write.
    const at = (hours: number) =>
      new Date(NOW + hours * HOUR).toISOString().slice(0, 19);
    const validity = (outcome: ReturnType<typeof send>) =>
      outbox.message(outcome.send.id as never).validUntil?.slice(0, 19);
    expect(validity(send("y1", {}))).toBe(at(48));
    expect(validity(send("y2", { validHours: TIME_SENSITIVE_HOURS }))).toBe(
      at(24)
    );
    expect(validity(send("y3", { validHours: null }))).toBe(at(48));
    expect(validity(send("y4", { validHours: 24, validUntil: at(2) }))).toBe(
      at(2)
    );
    // The bounds: 1 hour and 31 days.
    expect(validity(send("y5", { validHours: 1 }))).toBe(at(1));
    expect(validity(send("y6", { validHours: 744 }))).toBe(at(744));
    for (const validHours of [0, 745, 1.5, -24])
      expect(
        refusal(() => send(`bad-${validHours}`, { validHours })).fields
      ).toEqual({ validHours: "1 ile 744 saat arasında bir tam sayı girin." });
  });
});

describe("a campaign in region order that keeps an address to one day", () => {
  /** A source of members with regions and addresses (a recall list). */
  const people: RecipientInput[] = [
    {
      name: "Ayşe",
      phone: "05320000001",
      region: "Kadıköy",
      addressKey: "Moda Cad. 1",
    },
    {
      name: "Burak",
      phone: "05320000002",
      region: "Çankaya",
      addressKey: "Kızılay 5",
    },
    {
      name: "Cem",
      phone: "05320000003",
      region: "Cebeci",
      addressKey: "Sokak 9",
    },
    {
      name: "Deniz",
      phone: "05320000004",
      region: "Kadıköy",
      addressKey: "moda  cad. 1",
    },
    { name: "Ece", phone: "05320000005" },
    {
      name: "Fatma",
      phone: "05320000006",
      region: "Çankaya",
      addressKey: "Atatürk 2",
    },
    {
      name: "Gül",
      phone: "05320000007",
      region: "Kadıköy",
      addressKey: "Bahariye 3",
    },
  ];
  const world = (members: readonly RecipientInput[] = people) => {
    const base = setup({
      audienceSources: {
        hatirlatma: { label: "Hatırlatma listesi", resolve: () => members },
      },
    });
    base.template({
      code: "sezon",
      body: "Sayın {{recipient.name}}, bakım zamanı.",
    });
    const list = base.service.saveAudience({
      name: "Bakımı gelenler",
      source: "hatirlatma",
    });
    return { ...base, list };
  };
  const order = (
    service: ReturnType<typeof setup>["service"],
    id: Parameters<ReturnType<typeof setup>["service"]["getCampaign"]>[0]
  ) =>
    service
      .campaignRecipients(id, { limit: 100 })
      .rows.map((row) => `${row.sequence}:${row.name}`);

  test("region order freezes the list by region (Turkish), then address, then name; no region last", () => {
    const { service, list } = world();
    const draft = service.saveCampaign({
      name: "Bölgeye göre",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 100,
      orderBy: "region",
    });
    expect(draft).toMatchObject({
      orderBy: "region",
      sameAddressSameDay: false,
    });
    const running = service.startCampaign(draft.id, draft.version);
    expect(order(service, running.id)).toEqual([
      "1:Cem",
      "2:Fatma",
      "3:Burak",
      "4:Gül",
      "5:Ayşe",
      "6:Deniz",
      "7:Ece",
    ]);
    const rows = service.campaignRecipients(running.id, { limit: 100 }).rows;
    expect(rows[3]).toMatchObject({
      region: "Kadıköy",
      addressKey: "bahariye 3",
    });
    expect(rows[6]).toMatchObject({ region: null, addressKey: null });
  });

  test("name order stays the default; a campaign saved before keeps it", () => {
    const { service, list } = world();
    const draft = service.saveCampaign({
      name: "Ada göre",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 100,
    });
    expect(draft).toMatchObject({ orderBy: "name", sameAddressSameDay: false });
    service.startCampaign(draft.id, draft.version);
    expect(order(service, draft.id)).toEqual([
      "1:Ayşe",
      "2:Burak",
      "3:Cem",
      "4:Deniz",
      "5:Ece",
      "6:Fatma",
      "7:Gül",
    ]);
  });

  test("the people of one address go one after another and on the same day, as the plan says", () => {
    const { service, list, setNow } = world();
    const draft = service.saveCampaign({
      name: "Aynı adres",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 3,
      sameAddressSameDay: true,
    });
    // Name order with Deniz brought next to Ayşe (one address, folded alike).
    const plan = service.campaignPlan(draft.id);
    expect(plan).toEqual([
      { date: "2026-11-12", count: 3 },
      { date: "2026-11-13", count: 3 },
      { date: "2026-11-14", count: 1 },
    ]);
    const running = service.startCampaign(draft.id, draft.version);
    expect(order(service, running.id)).toEqual([
      "1:Ayşe",
      "2:Deniz",
      "3:Burak",
      "4:Cem",
      "5:Ece",
      "6:Fatma",
      "7:Gül",
    ]);
    expect(service.campaignPlan(running.id)).toEqual(plan);
    expect(service.runCampaigns().submitted).toBe(3);
    setNow(NOW + DAY);
    expect(service.runCampaigns().submitted).toBe(3);
    setNow(NOW + 2 * DAY);
    const last = service.runCampaigns();
    expect(last).toMatchObject({ submitted: 1, finished: [running.id] });
  });

  test("an address that does not fit in what is left of the day waits; one larger than a day splits", () => {
    const members: RecipientInput[] = [
      { name: "A1", phone: "05320000011", addressKey: "Blok A" },
      { name: "A2", phone: "05320000012", addressKey: "Blok A" },
      { name: "B1", phone: "05320000021", addressKey: "Blok B" },
      { name: "B2", phone: "05320000022", addressKey: "Blok B" },
      { name: "C1", phone: "05320000031", addressKey: "Blok C" },
      { name: "C2", phone: "05320000032", addressKey: "Blok C" },
      { name: "C3", phone: "05320000033", addressKey: "Blok C" },
      { name: "C4", phone: "05320000034", addressKey: "Blok C" },
      { name: "C5", phone: "05320000035", addressKey: "Blok C" },
      { name: "D1", phone: "", addressKey: "Blok D" },
      { name: "D2", phone: "05320000042", addressKey: "Blok D" },
    ];
    const { service, list, setNow } = world(members);
    const draft = service.saveCampaign({
      name: "Bloklar",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 3,
      sameAddressSameDay: true,
    });
    expect(service.campaignPlan(draft.id)).toEqual([
      { date: "2026-11-12", count: 2 },
      { date: "2026-11-13", count: 3 },
      { date: "2026-11-14", count: 3 },
      { date: "2026-11-15", count: 3 },
    ]);
    const running = service.startCampaign(draft.id, draft.version);
    const submittedOn = () =>
      Object.fromEntries(
        service
          .campaignRecipients(running.id, { limit: 100 })
          .rows.map((row) => [row.name, row.submittedOn ?? row.status])
      );
    // Day 1: Blok A (2); Blok B (2) does not fit in the 1 left and waits, though there is room.
    expect(service.runCampaigns()).toMatchObject({ submitted: 2, skipped: 0 });
    // Running again the same day sends nothing new: Blok B still does not fit.
    expect(service.runCampaigns()).toMatchObject({ submitted: 0 });
    expect(service.campaignPlan(running.id)).toEqual([
      { date: "2026-11-13", count: 3 },
      { date: "2026-11-14", count: 3 },
      { date: "2026-11-15", count: 3 },
    ]);
    // Day 2: Blok B (2), then Blok C (5, more than a day) goes on as it fits.
    setNow(NOW + DAY);
    expect(service.runCampaigns().submitted).toBe(3);
    // Day 3: the rest of Blok C fits only partly: 4 left, 3 today.
    setNow(NOW + 2 * DAY);
    expect(service.runCampaigns().submitted).toBe(3);
    // Day 4: C5 and Blok D (D1 without a phone is left out and uses no capacity).
    setNow(NOW + 3 * DAY);
    expect(service.runCampaigns()).toMatchObject({
      submitted: 2,
      skipped: 1,
      finished: [running.id],
    });
    expect(submittedOn()).toEqual({
      A1: "2026-11-12",
      A2: "2026-11-12",
      B1: "2026-11-13",
      B2: "2026-11-13",
      C1: "2026-11-13",
      C2: "2026-11-14",
      C3: "2026-11-14",
      C4: "2026-11-14",
      C5: "2026-11-15",
      D1: "skipped",
      D2: "2026-11-15",
    });
  });

  test("a party list gives each contact its city and district as region and its address as key", () => {
    const { service, contact } = setup();
    contact({
      name: "Zeynep",
      phone: "05320000001",
      city: "Ankara",
      district: "Çankaya",
      address: "Kızılay Mah. 5",
    });
    contact({
      name: "Ahmet",
      phone: "05320000002",
      city: "İstanbul",
      district: "Kadıköy",
      address: "Moda Cad. 1",
    });
    contact({
      name: "Mehmet",
      phone: "05320000003",
      city: "İstanbul",
      district: "Kadıköy",
      address: "MODA cad.  1",
    });
    contact({ name: "Cansu", phone: "05320000004" });
    const list = service.saveAudience({ name: "Herkes", source: "party" });
    const rows = service.audienceMembers(list.id).rows;
    expect(rows.map((row) => [row.name, row.region, row.addressKey])).toEqual([
      ["Ahmet", "İstanbul / Kadıköy", "moda cad. 1, kadikoy, istanbul"],
      ["Cansu", undefined, undefined],
      ["Mehmet", "İstanbul / Kadıköy", "moda cad. 1, kadikoy, istanbul"],
      ["Zeynep", "Ankara / Çankaya", "kizilay mah. 5, cankaya, ankara"],
    ]);
  });

  test("a contact added to a list by hand, or given by a source, takes its card's region and address", () => {
    const { service, contact, template } = setup({
      audienceSources: {
        hatirlatma: {
          label: "Hatırlatma listesi",
          resolve: () => [
            // A contact without a place takes its card's; one with a place keeps it.
            { partyType: "party.contact", partyId: deniz.id },
            {
              partyType: "party.contact",
              partyId: ece.id,
              region: "Merkez",
              addressKey: "Depo 1",
            },
          ],
        },
      },
    });
    template({
      code: "sezon",
      body: "Sayın {{recipient.name}}, bakım zamanı.",
    });
    contact({
      name: "Ayşe",
      kind: "supplier",
      phone: "05320000001",
      city: "İstanbul",
      district: "Kadıköy",
      address: "Moda Cad. 1",
    });
    contact({
      name: "Burak",
      kind: "supplier",
      phone: "05320000002",
      city: "Ankara",
      district: "Çankaya",
      address: "Kızılay 5",
    });
    contact({
      name: "Cem",
      kind: "supplier",
      phone: "05320000003",
      city: "İzmir",
      district: "Bornova",
      address: "Sokak 9",
    });
    // Not a supplier: on the list only because it is added by hand. Ayşe's address.
    const zeki = contact({
      name: "Zeki",
      phone: "05320000009",
      city: "İstanbul",
      district: "Kadıköy",
      address: "MODA cad. 1",
    });
    const deniz = contact({
      name: "Deniz",
      phone: "05320000004",
      city: "Ankara",
      district: "Çankaya",
      address: "Atatürk 2",
    });
    const ece = contact({
      name: "Ece",
      phone: "05320000005",
      city: "Bursa",
      district: "Nilüfer",
      address: "Çarşı 3",
    });
    const list = service.saveAudience({
      name: "Tedarikçiler",
      source: "party",
      filter: { kind: "supplier" },
      include: [{ partyType: "party.contact", partyId: zeki.id }],
    });
    expect(
      service
        .audienceMembers(list.id)
        .rows.map((row) => [row.name, row.region, row.addressKey])
    ).toEqual([
      ["Ayşe", "İstanbul / Kadıköy", "moda cad. 1, kadikoy, istanbul"],
      ["Burak", "Ankara / Çankaya", "kizilay 5, cankaya, ankara"],
      ["Cem", "İzmir / Bornova", "sokak 9, bornova, izmir"],
      ["Zeki", "İstanbul / Kadıköy", "moda cad. 1, kadikoy, istanbul"],
    ]);
    // Region order puts Zeki in Kadıköy, not last; one address one day sends him with Ayşe.
    const byRegion = service.saveCampaign({
      name: "Bölgeye göre",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 100,
      orderBy: "region",
      sameAddressSameDay: true,
    });
    service.startCampaign(byRegion.id, byRegion.version);
    expect(
      service
        .campaignRecipients(byRegion.id, { limit: 100 })
        .rows.map((row) => `${row.sequence}:${row.name}`)
    ).toEqual(["1:Burak", "2:Ayşe", "3:Zeki", "4:Cem"]);
    const byName = service.saveCampaign({
      name: "Aynı adres",
      templateCode: "sezon",
      audienceId: list.id,
      dailyCap: 2,
      sameAddressSameDay: true,
    });
    expect(service.campaignPlan(byName.id)).toEqual([
      { date: "2026-11-12", count: 2 },
      { date: "2026-11-13", count: 2 },
    ]);
    service.startCampaign(byName.id, byName.version);
    expect(
      service
        .campaignRecipients(byName.id, { limit: 100 })
        .rows.map((row) => `${row.sequence}:${row.name}`)
    ).toEqual(["1:Ayşe", "2:Zeki", "3:Burak", "4:Cem"]);

    const sourced = service.saveAudience({
      name: "Bakımı gelenler",
      source: "hatirlatma",
    });
    expect(
      service
        .audienceMembers(sourced.id)
        .rows.map((row) => [row.name, row.region, row.addressKey])
    ).toEqual([
      ["Deniz", "Ankara / Çankaya", "ataturk 2, cankaya, ankara"],
      ["Ece", "Merkez", "depo 1"],
    ]);
  });

  test("a source's contact with its place given needs no contacts port", () => {
    const { service, template } = setup({
      withoutContacts: true,
      audienceSources: {
        hatirlatma: {
          label: "Hatırlatma listesi",
          resolve: () => [
            {
              partyType: "party.contact",
              partyId: "0190a0a0-0000-7000-8000-000000000001",
              name: "Deniz",
              phone: "05320000004",
              email: "deniz@example.com",
            },
          ],
        },
      },
    });
    template({
      code: "sezon",
      body: "Sayın {{recipient.name}}, bakım zamanı.",
    });
    const list = service.saveAudience({
      name: "Bakımı gelenler",
      source: "hatirlatma",
    });
    expect(service.audienceMembers(list.id).rows).toEqual([
      expect.objectContaining({ name: "Deniz", phone: "+905320000004" }),
    ]);
    expect(service.audienceMembers(list.id).rows[0]).not.toHaveProperty(
      "region"
    );
  });
});
