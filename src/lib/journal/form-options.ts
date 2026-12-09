/** Opcje formularzy (z DAL) → listy do pól wyboru w przeglądarce. */
import { STAKEHOLDER_TYPE_LABEL } from "./labels";
import type { JournalFormOptions } from "./queries";

export function toEntryFormOptions(o: JournalFormOptions) {
  return {
    domains: o.domains,
    clients: o.clients,
    mps: o.mps.map((m) => ({
      id: m.id,
      label: `${m.firstLastName} (${m.club ?? "—"})${m.active ? "" : " — mandat wygasł"}`,
    })),
    stakeholders: o.stakeholders.map((s) => ({
      id: s.id,
      label: `${s.name}${s.organization && s.organization !== s.name ? ` — ${s.organization}` : ""} · ${STAKEHOLDER_TYPE_LABEL[s.type]}`,
    })),
    processes: o.processes.map((p) => ({ id: p.id, label: p.title })),
  };
}
