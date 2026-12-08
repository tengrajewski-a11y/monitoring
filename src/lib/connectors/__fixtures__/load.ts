import fs from "node:fs";
import path from "node:path";

/** Wczytuje fixturę (przyciętą, prawdziwą odpowiedź źródła) z katalogu `__fixtures__`. */
export function loadFixtureText(relativePath: string): string {
  return fs.readFileSync(path.join(__dirname, relativePath), "utf8");
}

export function loadFixture<T>(relativePath: string): T {
  return JSON.parse(loadFixtureText(relativePath)) as T;
}
