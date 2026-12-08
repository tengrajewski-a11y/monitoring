// Uruchamia serwer Next.js (server.js z output: "standalone") w procesie Electrona w trybie Node
// (ELECTRON_RUN_AS_NODE=1). Kopiowany przez scripts/desktop/build.mjs do katalogu serwera (obok server.js).
//
// Pilnuje, żeby serwer nie został "sierotą": kończy się, gdy zniknie proces główny aplikacji
// (zamknięty kanał IPC albo nieistniejący PID rodzica).
"use strict";

const parentPid = Number(process.env.OMNITORING_PARENT_PID || 0);

if (typeof process.send === "function") {
  process.on("disconnect", () => process.exit(0));
}

if (parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch (err) {
      if (err && err.code !== "EPERM") process.exit(0);
    }
  }, 2000).unref();
}

process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

require("./server.js");
