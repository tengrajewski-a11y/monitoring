import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotebookPen, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getJournalFormOptions, getProcess } from "@/lib/journal/queries";
import {
  PROCESS_STATUS_LABEL,
  PROCESS_STATUS_TONE,
  STAKEHOLDER_TYPE_LABEL,
  VISIBILITY_LABEL,
} from "@/lib/journal/labels";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { toWarsawDateInput } from "@/lib/journal/text";
import { SOURCE_LABEL } from "@/lib/labels";
import { ConfirmSubmit } from "@/components/journal/ConfirmSubmit";
import { EntryRow } from "@/components/journal/EntryCard";
import { MilestoneForm, ProcessForm } from "@/components/journal/ProcessForms";
import { RichText } from "@/components/journal/RichText";
import { MilestoneTimeline, formatDay } from "@/components/journal/Timeline";
import { Badge, Card, DomainChip, EmptyState, List, MetaList, PageHeader, Section, buttonClasses } from "@/components/ui";
import { deleteMilestoneAction, deleteProcessAction, saveMilestoneAction, updateProcessAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Proces" };

export default async function ProcessPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const [p, options] = await Promise.all([getProcess(user, id), getJournalFormOptions(user)]);
  if (!p) notFound();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/procesy", label: "Procesy" }}
        eyebrow={
          <span className="inline-flex flex-wrap items-center gap-2 normal-case tracking-normal">
            <Badge tone={PROCESS_STATUS_TONE[p.status]}>{PROCESS_STATUS_LABEL[p.status]}</Badge>
            <span className="text-xs font-medium text-secondary">{p.region}</span>
            {staff && <span className="text-xs text-muted">{VISIBILITY_LABEL[p.visibility]}</span>}
          </span>
        }
        title={p.title}
        actions={
          staff ? (
            <>
              <Link href={`/dziennik?proces=${p.id}#nowy-wpis`} className={buttonClasses({ variant: "primary" })}>
                <NotebookPen size={15} aria-hidden="true" />
                Dodaj wpis
              </Link>
              <form action={deleteProcessAction}>
                <input type="hidden" name="id" value={p.id} />
                <ConfirmSubmit
                  message="Usunąć proces wraz z kamieniami milowymi?"
                  className={buttonClasses({ variant: "ghost", className: "text-danger hover:bg-danger-soft hover:text-danger" })}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Usuń
                </ConfirmSubmit>
              </form>
            </>
          ) : undefined
        }
      />

      <Card>
        <MetaList
          className="lg:grid-cols-4"
          items={[
            { label: "Początek", value: formatDay(p.startDate) },
            { label: "Koniec (plan)", value: formatDay(p.endDate) },
            { label: "Kamienie milowe", value: String(p.milestones.length) },
            { label: "Tagi", value: p.tags.length ? p.tags.map((t) => `#${t}`).join(" ") : "—" },
          ]}
        />
        {p.description && <RichText text={p.description} className="mt-5 border-t border-border pt-4" />}
        {(p.domains.length > 0 || (p.clients && p.clients.length > 0)) && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {p.domains.map((d) => (
              <DomainChip key={d.id} name={d.name} color={d.color} href={`/procesy?dziedzina=${d.slug}`} />
            ))}
            {p.clients &&
              p.clients.map((c) => (
                <Link key={c.id} href={`/klienci/${c.slug}`}>
                  <Badge tone="accent">{c.name}</Badge>
                </Link>
              ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Section title="Kamienie milowe">
          <Card>
            {p.milestones.length === 0 ? (
              <p className="text-sm text-muted">Brak kamieni milowych.</p>
            ) : (
              <MilestoneTimeline
                milestones={p.milestones}
                renderActions={
                  staff
                    ? (m) => (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-medium text-muted hover:text-foreground">
                            Edytuj / usuń
                          </summary>
                          <div className="mt-2 rounded-md border border-border p-3">
                            <MilestoneForm
                              action={saveMilestoneAction}
                              processId={p.id}
                              defaults={{
                                milestoneId: m.id,
                                title: m.title,
                                description: m.description ?? "",
                                plannedDate: toWarsawDateInput(m.plannedDate),
                                actualDate: toWarsawDateInput(m.actualDate),
                                status: m.status,
                                itemLink: m.item ? `/monitoring/${m.item.id}` : "",
                              }}
                            />
                            <form action={deleteMilestoneAction} className="mt-2">
                              <input type="hidden" name="processId" value={p.id} />
                              <input type="hidden" name="milestoneId" value={m.id} />
                              <ConfirmSubmit
                                message="Usunąć kamień milowy?"
                                className={buttonClasses({ variant: "ghost", size: "sm", className: "text-danger" })}
                              >
                                Usuń kamień
                              </ConfirmSubmit>
                            </form>
                          </div>
                        </details>
                      )
                    : undefined
                }
              />
            )}
          </Card>
          {staff && (
            <Card>
              <h3 className="mb-3 text-sm font-semibold text-foreground">Nowy kamień milowy</h3>
              <MilestoneForm action={saveMilestoneAction} processId={p.id} />
            </Card>
          )}
        </Section>

        <div className="flex flex-col gap-6">
          {p.items.length > 0 && (
            <Section title="Pozycje monitoringu">
              <List>
                {p.items.map((i) => (
                  <li key={i.id} className="px-4 py-3 text-sm sm:px-5">
                    <Link href={`/monitoring/${i.id}`} className="font-medium text-accent-text hover:underline">
                      {i.title}
                    </Link>
                    <span className="text-muted"> — {SOURCE_LABEL[i.source] ?? i.source}</span>
                  </li>
                ))}
              </List>
            </Section>
          )}
          {p.stakeholders.length > 0 && (
            <Section title="Interesariusze">
              <List>
                {p.stakeholders.map((s) => (
                  <li key={s.id} className="px-4 py-3 text-sm sm:px-5">
                    <Link href={`/ludzie/ekosystem/${s.id}`} className="font-medium text-accent-text hover:underline">
                      {s.name}
                    </Link>
                    <span className="text-muted"> — {STAKEHOLDER_TYPE_LABEL[s.type]}</span>
                  </li>
                ))}
              </List>
            </Section>
          )}
        </div>
      </div>

      <Section title="Wpisy z dziennika">
        {p.entries.length === 0 ? (
          <EmptyState compact title="Brak wpisów powiązanych z procesem" />
        ) : (
          <List>
            {p.entries.map((e) => (
              <EntryRow key={e.id} entry={e} showVisibility={staff} />
            ))}
          </List>
        )}
      </Section>

      {staff && options && (
        <Section id="edycja" title="Edycja procesu">
          <Card>
            <ProcessForm
              mode="edit"
              action={updateProcessAction}
              options={toEntryFormOptions(options)}
              defaults={{
                id: p.id,
                title: p.title,
                description: p.description ?? "",
                region: p.region,
                status: p.status,
                startDate: toWarsawDateInput(p.startDate),
                endDate: toWarsawDateInput(p.endDate),
                tags: p.tags.join(", "),
                visibility: p.visibility,
                domainIds: p.domains.map((d) => d.id),
                clientIds: p.clients ? p.clients.map((c) => c.id) : [],
                stakeholderIds: p.stakeholders.map((s) => s.id),
                itemLinks: p.items.map((i) => `/monitoring/${i.id}`).join(" "),
              }}
            />
          </Card>
        </Section>
      )}
    </div>
  );
}
