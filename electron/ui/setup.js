// Okno konfiguracji: wybór trybu pracy (serwer agencji / ten komputer).
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const sections = ["choose", "remote", "local", "progress"];
  let state = null;

  function show(name) {
    for (const s of sections) $(s).hidden = s !== name;
    const focus = { remote: "remote-url", local: state && !state.localInitialized ? "admin-email" : "local-submit" }[name];
    if (focus) setTimeout(() => $(focus)?.focus(), 0);
  }

  function message(el, text, kind) {
    el.textContent = text || "";
    el.hidden = !text;
    if (kind) el.className = `msg ${kind}`;
  }

  async function init() {
    state = await window.omni.getState();
    if (state.remoteUrl) $("remote-url").value = state.remoteUrl;
    if (state.mode === "remote") $("pick-remote").classList.add("selected");
    if (state.mode === "local") $("pick-local").classList.add("selected");
    if (state.localWarning) message($("local-warning"), state.localWarning, "warn");
    $("local-where").textContent = `Dane i logi: ${state.userData}`;
    if (state.localInitialized) {
      $("local-new").hidden = true;
      $("local-existing").hidden = false;
      $("local-existing").textContent = `Tryb lokalny jest już skonfigurowany${state.adminEmail ? ` (administrator: ${state.adminEmail})` : ""}. Dane zostaną zachowane.`;
      $("local-lead").textContent = state.localRunning
        ? "Tryb lokalny jest uruchomiony."
        : "Uruchomimy wbudowaną bazę danych i serwer aplikacji na tym komputerze.";
      $("local-submit").textContent = state.localRunning ? "Wróć do aplikacji" : "Uruchom tryb lokalny";
    }
  }

  $("pick-remote").addEventListener("click", () => show("remote"));
  $("pick-local").addEventListener("click", () => show("local"));
  for (const b of document.querySelectorAll("button.back")) b.addEventListener("click", () => show("choose"));

  $("remote-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("remote-submit");
    btn.disabled = true;
    message($("remote-msg"), "Sprawdzam serwer…", "warn");
    try {
      const res = await window.omni.useRemote($("remote-url").value);
      if (res.ok) {
        message($("remote-msg"), `Połączono z ${res.url}${res.warning ? ` — ${res.warning}` : ""}`, "ok");
      } else {
        message($("remote-msg"), res.error || "Nie udało się połączyć z serwerem.", "error");
      }
    } catch (err) {
      message($("remote-msg"), String(err && err.message ? err.message : err), "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("local-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("local-msg");
    message(msg, "");
    const form = {
      name: $("admin-name").value,
      email: $("admin-email").value,
      password: $("admin-password").value,
      password2: $("admin-password2").value,
    };
    if (!state.localInitialized && form.password !== form.password2) {
      message(msg, "Hasła nie są identyczne.", "error");
      return;
    }
    $("local-submit").disabled = true;
    try {
      const res = await window.omni.useLocal(form);
      if (!res.ok) {
        message(msg, res.error || "Nie udało się uruchomić trybu lokalnego.", "error");
      } else if (res.started) {
        $("progress-steps").textContent = "";
        show("progress");
      }
    } catch (err) {
      message(msg, String(err && err.message ? err.message : err), "error");
    } finally {
      $("local-submit").disabled = false;
    }
  });

  let last = null;
  window.omni.onProgress((text) => {
    if (last) {
      const li = document.createElement("li");
      li.textContent = last;
      $("progress-steps").appendChild(li);
    }
    last = text;
    $("progress-text").textContent = text;
  });

  init();
})();
