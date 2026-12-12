import { describe, expect, test } from "vitest";

import { isCommunicationError, LIMITS } from "../../lib/index";
import type { AudienceId, AudienceSource } from "../../lib/index";
import { setup } from "../support/communication";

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

const ID = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c71";

describe("broadcast lists", () => {
  test("a party list selects contacts by domain-party's query, with people added and left out", () => {
    const { service, party, contact } = setup();
    const tag = party.tags.save({ name: "Sendika" });
    const zeynep = contact({
      name: "Zeynep",
      phone: "05321111111",
      tagIds: [tag.id],
    });
    const can = contact({
      name: "Can",
      email: "can@ornek.com",
      tagIds: [tag.id],
    });
    const sule = contact({
      name: "Şule",
      phone: "05322222222",
      tagIds: [tag.id],
    });
    const other = contact({ name: "Ömer", phone: "05323333333" });
    contact({ name: "Tedarikçi", kind: "supplier", tagIds: [tag.id] });
    const list = service.saveAudience({
      name: "  Sendika üyeleri ",
      source: "party",
      filter: { tagId: tag.id, kind: "customer", status: "active", query: "" },
      include: [{ partyType: "party.contact", partyId: other.id }],
      exclude: [{ partyType: "party.contact", partyId: sule.id }],
      note: "aylık",
    });
    expect(list).toMatchObject({
      name: "Sendika üyeleri",
      source: "party",
      isActive: true,
      note: "aylık",
    });
    const members = service.audienceMembers(list.id);
    expect(members.total).toBe(3);
    expect(members.rows.map((m) => m.name)).toEqual(["Can", "Ömer", "Zeynep"]);
    expect(members.rows[0]).toEqual({
      partyType: "party.contact",
      partyId: can.id,
      name: "Can",
      phone: null,
      email: "can@ornek.com",
      recipientType: "BIREYSEL",
      locale: "tr",
      data: {},
    });
    expect(service.audienceMembers(list.id, { limit: 1 }).rows).toHaveLength(1);
    expect(zeynep.id).toBeDefined();
  });

  test("a program's own source resolves its filter; duplicates and unknown sources", () => {
    const flats: AudienceSource = {
      label: "Site sakinleri",
      check: (filter) =>
        typeof filter.blok === "string" ? null : "Blok seçin.",
      resolve: (filter) => [
        { name: `${filter.blok as string}-1`, phone: "05321111111" },
        { name: `${filter.blok as string}-1`, phone: "05321111111" },
        {
          name: `${filter.blok as string}-2`,
          email: "b2@ornek.com",
          data: { daire: 2 },
        },
      ],
    };
    const { service } = setup({
      audienceSources: {
        site: flats,
        bos: { label: "Boş", resolve: () => [] },
      },
    });
    expect(
      refusal(() =>
        service.saveAudience({ name: "A", source: "site", filter: {} })
      ).fields
    ).toEqual({
      filter: "Blok seçin.",
    });
    const list = service.saveAudience({
      name: "A blok",
      source: "site",
      filter: { blok: "A" },
    });
    expect(service.audienceMembers(list.id).rows.map((m) => m.name)).toEqual([
      "A-1",
      "A-2",
    ]);
    expect(service.saveAudience({ name: "Boş", source: "bos" }).filter).toEqual(
      {}
    );
    expect(
      refusal(() => service.saveAudience({ name: "x", source: "yok" })).fields
    ).toEqual({
      source: "“yok” kaynağı bu programda tanımlı değil.",
    });
    expect(
      refusal(() =>
        service.saveAudience({
          name: "x",
          source: "party",
          filter: { renk: "mavi" },
        })
      ).fields
    ).toEqual({
      filter: "Geçerli bir seçim yapın.",
    });
    for (const filter of [
      { query: 3 },
      { kind: "kral" },
      { status: "silik" },
      { tagId: "x" },
    ])
      expect(
        refusal(() =>
          service.saveAudience({ name: "x", source: "party", filter })
        ).code
      ).toBe("invalidInput");
    expect(
      service.saveAudience({
        name: "x",
        source: "party",
        filter: { tagId: null, groupId: ID },
      }).filter
    ).toEqual({ tagId: null, groupId: ID });
  });

  test("changes, lists by name and removes a list; a list in an open campaign stays", () => {
    const { service, template, contact } = setup();
    contact({ name: "Ali", phone: "05321234567" });
    template();
    const list = service.saveAudience({ name: "Bütün", source: "party" });
    const changed = service.saveAudience({
      id: list.id,
      version: list.version,
      name: "Hepsi",
      source: "party",
      isActive: false,
    });
    expect(changed).toMatchObject({
      name: "Hepsi",
      isActive: false,
      version: 2,
    });
    const second = service.saveAudience({
      name: "Çiçekçiler",
      source: "party",
    });
    expect(service.listAudiences().map((a) => a.name)).toEqual([
      "Çiçekçiler",
      "Hepsi",
    ]);
    expect(service.listAudiences({ query: "cicek" }).map((a) => a.id)).toEqual([
      second.id,
    ]);
    const campaign = service.saveCampaign({
      name: "K",
      templateCode: "ready",
      audienceId: list.id,
      dailyCap: 10,
    });
    expect(refusal(() => service.removeAudience(list.id, 2)).code).toBe(
      "audienceInUse"
    );
    service.cancelCampaign(campaign.id, campaign.version);
    service.removeAudience(list.id, 2);
    expect(refusal(() => service.getAudience(list.id)).code).toBe(
      "audienceNotFound"
    );
    expect(refusal(() => service.getAudience("y" as AudienceId)).code).toBe(
      "audienceNotFound"
    );
  });

  test("a list that selects too many people is refused", () => {
    const many: AudienceSource = {
      label: "Çok",
      resolve: (_filter, { limit }) =>
        Array.from({ length: limit }, (_, index) => ({
          name: `K${index}`,
          phone: `0532${String(index).padStart(7, "0")}`,
        })),
    };
    const { service } = setup({ audienceSources: { cok: many } });
    const list = service.saveAudience({ name: "Çok", source: "cok" });
    expect(refusal(() => service.audienceMembers(list.id)).code).toBe(
      "audienceTooLarge"
    );
    expect(LIMITS.audience).toBe(50_000);
  });

  test("a party list reads domain-party page by page and stops at the limit", () => {
    const { service, party } = setup();
    const pages: number[] = [];
    const fake = {
      get: party.contacts.get,
      list: (query: { offset?: number; limit?: number } = {}) => {
        pages.push(query.offset ?? 0);
        const rows = Array.from({ length: query.limit ?? 0 }, (_, index) => ({
          ...party.contacts.save({
            kind: "customer",
            name: `K${(query.offset ?? 0) + index}`,
          }),
          balanceBase: 0,
        }));
        return { rows: rows as never, total: 2_500 };
      },
    };
    const paged = setup({
      contacts: {
        ...fake,
        list: (q) => {
          const page = fake.list(q);
          return {
            rows: (page.rows as unknown[]).slice(
              0,
              (q?.offset ?? 0) >= 2_000 ? 500 : 1_000
            ) as never,
            total: 2_500,
          };
        },
      },
    });
    const list = paged.service.saveAudience({ name: "Hepsi", source: "party" });
    expect(paged.service.audienceMembers(list.id).total).toBe(2_500);
    expect(pages).toEqual([0, 1_000, 2_000]);
    const endless = setup({
      contacts: {
        get: party.contacts.get,
        list: (q) => ({
          rows: Array.from({ length: 1_000 }, (_, index) => ({
            id: `0193a3c4-7e21-7a3b-9c4d-${String((q?.offset ?? 0) + index).padStart(12, "0")}`,
            name: "K",
            phone: "",
            email: "",
          })) as never,
          total: 100_000,
        }),
      },
    });
    const big = endless.service.saveAudience({
      name: "Büyük",
      source: "party",
    });
    expect(refusal(() => endless.service.audienceMembers(big.id)).code).toBe(
      "audienceTooLarge"
    );
    expect(service).toBeDefined();
  });

  test("a list of a source the program no longer registers is refused when read", () => {
    const { service, db } = setup({
      audienceSources: { gecici: { label: "G", resolve: () => [] } },
    });
    const list = service.saveAudience({ name: "G", source: "gecici" });
    db.prepare(
      "UPDATE communication_audience SET source = 'eski' WHERE id = ?"
    ).run(list.id);
    expect(refusal(() => service.audienceMembers(list.id)).code).toBe(
      "unknownSource"
    );
  });
});
