import { describe, expect, it } from "vitest";
import { ADMIN_ROLES, ForbiddenError, STAFF_ROLES, assertRole, isAdminRole, isStaffRole } from "./roles";

describe("strażnicy ról", () => {
  it("isStaffRole: ADMIN i AGENCY tak, CLIENT i brak roli nie", () => {
    expect(isStaffRole("ADMIN")).toBe(true);
    expect(isStaffRole("AGENCY")).toBe(true);
    expect(isStaffRole("CLIENT")).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
    expect(isStaffRole(null)).toBe(false);
  });

  it("isAdminRole: tylko ADMIN", () => {
    expect(isAdminRole("ADMIN")).toBe(true);
    expect(isAdminRole("AGENCY")).toBe(false);
    expect(isAdminRole("CLIENT")).toBe(false);
  });

  it("assertRole przepuszcza dozwolone role i rzuca ForbiddenError dla pozostałych", () => {
    const agency = { role: "AGENCY" as const, sub: "u1" };
    expect(assertRole(agency, STAFF_ROLES)).toBe(agency);
    expect(() => assertRole(agency, ADMIN_ROLES)).toThrow(ForbiddenError);
    expect(() => assertRole({ role: "CLIENT" as const }, STAFF_ROLES)).toThrow(/Brak uprawnień/);
  });
});
