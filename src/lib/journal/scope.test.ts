import { describe, expect, it } from "vitest";
import { recordVisible, searchVisibility, sharedRecordWhere } from "./scope";
import { chunkVisible, scopeSql } from "../search/scope";
import type { AccessScope } from "../queries";

const staff: AccessScope = { all: true };
const clientA: AccessScope = { all: false, domainIds: ["energia"], clientId: "A" };
const noClient: AccessScope = { all: false, domainIds: ["energia"] };

describe("widoczność rekordów dziennika", () => {
  it("zespół widzi wszystko", () => {
    expect(recordVisible({ visibility: "AGENCY", clientIds: [], domainIds: [] }, staff)).toBe(true);
    expect(sharedRecordWhere(staff)).toEqual({});
  });

  it("klient: tylko SHARED — swoje lub (bez klientów) z jego dziedzin", () => {
    expect(recordVisible({ visibility: "AGENCY", clientIds: ["A"], domainIds: ["energia"] }, clientA)).toBe(false);
    expect(recordVisible({ visibility: "SHARED", clientIds: ["A", "B"], domainIds: [] }, clientA)).toBe(true);
    expect(recordVisible({ visibility: "SHARED", clientIds: ["B"], domainIds: ["energia"] }, clientA)).toBe(false);
    expect(recordVisible({ visibility: "SHARED", clientIds: [], domainIds: ["energia"] }, clientA)).toBe(true);
    expect(recordVisible({ visibility: "SHARED", clientIds: [], domainIds: ["zdrowie"] }, clientA)).toBe(false);
    expect(recordVisible({ visibility: "SHARED", clientIds: [], domainIds: ["energia"] }, noClient)).toBe(false);
  });

  it("warunek Prisma dla klienta bez przypisania nic nie dopasowuje", () => {
    expect(sharedRecordWhere(noClient)).toEqual({ id: "__brak__" });
    expect(sharedRecordWhere(clientA)).toMatchObject({ visibility: "SHARED" });
  });

  it("widoczność w indeksie wyszukiwania", () => {
    expect(searchVisibility({ visibility: "AGENCY", clientIds: ["B", "A"], domainIds: ["e"] })).toEqual({
      visibility: "staff",
      clientIds: ["A", "B"],
    });
    expect(searchVisibility({ visibility: "SHARED", clientIds: ["A"], domainIds: [] })).toEqual({
      visibility: "client",
      clientIds: ["A"],
    });
    expect(searchVisibility({ visibility: "SHARED", clientIds: [], domainIds: ["e"] })).toEqual({
      visibility: "domain",
      clientIds: [],
    });
  });
});

describe("indeks wyszukiwania — dokumenty udostępnione klientom", () => {
  it("chunkVisible: `client` tylko dla wskazanych klientów, `staff` nigdy", () => {
    expect(chunkVisible({ visibility: "client", domainIds: [], clientIds: ["A"] }, clientA)).toBe(true);
    expect(chunkVisible({ visibility: "client", domainIds: ["energia"], clientIds: ["B"] }, clientA)).toBe(false);
    expect(chunkVisible({ visibility: "client", domainIds: [], clientIds: ["A"] }, noClient)).toBe(false);
    expect(chunkVisible({ visibility: "staff", domainIds: [], clientIds: ["A"] }, clientA)).toBe(false);
    expect(chunkVisible({ visibility: "client", domainIds: [], clientIds: ["B"] }, staff)).toBe(true);
  });

  it("scopeSql parametryzuje id klienta", () => {
    const sql = scopeSql(clientA);
    expect(sql.sql).toContain(`c.visibility = 'client' AND ? = ANY(c."clientIds")`);
    expect(sql.values).toEqual([["energia"], "A"]);
    expect(scopeSql({ all: false, domainIds: [], clientId: "A" }).values).toEqual(["A"]);
  });
});
