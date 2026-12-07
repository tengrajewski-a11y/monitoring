import { describe, expect, it } from "vitest";
import { pluralizePL } from "./labels";

describe("pluralizePL", () => {
  it("odmienia liczebniki zgodnie z polską gramatyką", () => {
    expect(pluralizePL(1, "pozycja", "pozycje", "pozycji")).toBe("pozycja");
    expect(pluralizePL(3, "pozycja", "pozycje", "pozycji")).toBe("pozycje");
    expect(pluralizePL(5, "pozycja", "pozycje", "pozycji")).toBe("pozycji");
    expect(pluralizePL(12, "pozycja", "pozycje", "pozycji")).toBe("pozycji");
    expect(pluralizePL(22, "pozycja", "pozycje", "pozycji")).toBe("pozycje");
  });
});
