// Okno diagnostyczne — każdy błąd startu kończy się tutaj (nigdy „goły” błąd 500).
"use strict";
(async function () {
  const $ = (id) => document.getElementById(id);
  const f = (await window.omni.getDiagnostic()) || {
    title: "Nie udało się uruchomić aplikacji",
    message: "Brak szczegółów błędu.",
  };
  document.title = `Omnitoring — ${f.title}`;
  $("title").textContent = f.title;
  $("message").textContent = f.message || "";
  $("technical").textContent = f.technical || "—";
  $("tech-box").hidden = !f.technical;
  $("log-title").textContent = `Ostatnie wpisy w logu (${f.logName || "main.log"})`;
  $("log-tail").textContent = f.logTail || "(log jest pusty)";
  $("main-tail").textContent = f.mainTail || "";
  // Najnowsze wpisy są na końcu logu — przewijamy na dół.
  for (const id of ["log-tail", "main-tail", "technical"]) $(id).scrollTop = $(id).scrollHeight;
  $("main-box").hidden = !f.mainTail;
  $("log-dir").textContent = f.logDir || "";
  $("user-data").textContent = f.userData || "";
  $("version").textContent = [f.version, f.platform].filter(Boolean).join(" · ");
  if (f.context === "remote") {
    $("hint-line").textContent =
      "Sprawdź połączenie z internetem i czy serwer agencji działa. Możesz też zmienić adres serwera albo przejść na tryb lokalny.";
  }

  const details = () =>
    [
      `Omnitoring ${f.version || ""} — ${f.platform || ""}`,
      `${f.title}: ${f.message}`,
      f.step ? `Etap: ${f.step}` : "",
      f.technical ? `\nSzczegóły:\n${f.technical}` : "",
      f.logTail ? `\n--- ${f.logName} ---\n${f.logTail}` : "",
      f.mainTail ? `\n--- main.log ---\n${f.mainTail}` : "",
      `\nLogi: ${f.logDir}`,
    ]
      .filter(Boolean)
      .join("\n");

  $("retry").addEventListener("click", async () => {
    $("retry").disabled = true;
    await window.omni.retry();
  });
  $("open-logs").addEventListener("click", () => window.omni.openLogs());
  $("copy").addEventListener("click", async () => {
    await window.omni.copy(details());
    $("copied").hidden = false;
    setTimeout(() => ($("copied").hidden = true), 2500);
  });
  $("reconfigure").addEventListener("click", () => window.omni.reconfigure());
  $("quit").addEventListener("click", () => window.omni.quit());
})();
