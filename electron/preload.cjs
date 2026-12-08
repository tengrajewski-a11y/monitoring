// Most między oknami UI aplikacji (konfiguracja / diagnostyka / komunikaty) a procesem głównym.
// Okno główne (aplikacja Next.js) NIE dostaje tego skryptu — działa jak zwykła strona.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("omni", {
  getState: () => ipcRenderer.invoke("omni:get-state"),
  probeRemote: (url) => ipcRenderer.invoke("omni:probe-remote", url),
  useRemote: (url) => ipcRenderer.invoke("omni:use-remote", url),
  useLocal: (form) => ipcRenderer.invoke("omni:use-local", form),
  getDiagnostic: () => ipcRenderer.invoke("omni:get-diagnostic"),
  openLogs: () => ipcRenderer.invoke("omni:open-logs"),
  copy: (text) => ipcRenderer.invoke("omni:copy", text),
  retry: () => ipcRenderer.invoke("omni:retry"),
  reconfigure: () => ipcRenderer.invoke("omni:reconfigure"),
  noticeAction: (action) => ipcRenderer.invoke("omni:notice-action", action),
  quit: () => ipcRenderer.invoke("omni:quit"),
  onProgress: (cb) => {
    const listener = (_e, text) => cb(String(text));
    ipcRenderer.on("omni:progress", listener);
    return () => ipcRenderer.removeListener("omni:progress", listener);
  },
  onNotice: (cb) => {
    const listener = (_e, state) => cb(String(state));
    ipcRenderer.on("omni:notice", listener);
    return () => ipcRenderer.removeListener("omni:notice", listener);
  },
});
