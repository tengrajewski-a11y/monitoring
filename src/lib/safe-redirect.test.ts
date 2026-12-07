import { describe, expect, it } from "vitest";
import { sanitizeNextPath } from "./safe-redirect";

describe("sanitizeNextPath (ochrona przed open redirect)", () => {
  it.each([
    ["/", "/"],
    ["/monitoring", "/monitoring"],
    ["/monitoring?dziedzina=energetyka-i-klimat&q=gaz", "/monitoring?dziedzina=energetyka-i-klimat&q=gaz"],
    ["/komisje/ESK#posiedzenie-3", "/komisje/ESK#posiedzenie-3"],
    ["/monitoring/../panel-admina", "/panel-admina"],
  ])("przepuszcza lokalną ścieżkę %s", (input, expected) => {
    expect(sanitizeNextPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example",
    "http://evil.example/login",
    "//evil.example",
    "//evil.example/path",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/%0a/evil",
    "javascript:alert(1)",
    "evil.example",
    "",
    "   ",
    "/login",
    "/login?next=/",
  ])("odrzuca %j", (input) => {
    const result = sanitizeNextPath(input);
    expect(result.startsWith("/")).toBe(true);
    expect(result.startsWith("//")).toBe(false);
    expect(new URL(result, "https://app.example").origin).toBe("https://app.example");
  });

  it("zwraca wartość domyślną dla niebezpiecznych danych", () => {
    expect(sanitizeNextPath("//evil.example")).toBe("/");
    expect(sanitizeNextPath("https://evil.example")).toBe("/");
    expect(sanitizeNextPath(undefined)).toBe("/");
    expect(sanitizeNextPath(["/a", "/b"])).toBe("/");
    expect(sanitizeNextPath(123)).toBe("/");
    expect(sanitizeNextPath("/" + "a".repeat(5000))).toBe("/");
    expect(sanitizeNextPath("https://evil.example", "/monitoring")).toBe("/monitoring");
  });
});
