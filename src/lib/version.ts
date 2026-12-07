import pkg from "../../package.json";

/** Wersja aplikacji (z package.json) — zwracana przez /api/health. */
export const APP_VERSION: string = pkg.version;
