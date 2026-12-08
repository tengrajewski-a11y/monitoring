"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const TEXT = {
    running: [
      "Pobieram dane…",
      "Pierwszy import z Sejmu, RCL, EUR-Lex i mediów może potrwać kilka minut. Możesz w tym czasie korzystać z aplikacji.",
    ],
    done: ["Dane pobrane", "Import zakończony. Odśwież widok, aby zobaczyć najnowsze pozycje."],
    error: [
      "Nie udało się pobrać wszystkich danych",
      "Sprawdź połączenie z internetem. Import ponowi się automatycznie albo użyj przycisku „Odśwież dane”.",
    ],
  };
  function render(state) {
    const [title, text] = TEXT[state] || TEXT.running;
    $("notice-title").textContent = title;
    $("notice-text").textContent = text;
    $("icon").className = state === "running" ? "spinner" : state === "done" ? "dot" : "dot err";
    $("reload").hidden = state !== "done";
    document.body.dataset.state = state;
  }
  render(new URLSearchParams(location.search).get("state") || "running");
  window.omni.onNotice(render);
  $("reload").addEventListener("click", () => window.omni.noticeAction("reload"));
  $("close").addEventListener("click", () => window.omni.noticeAction("close"));
})();
