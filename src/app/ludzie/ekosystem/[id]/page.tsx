import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowUpRight, Mail, NotebookPen, Phone, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getJournalFormOptions, getStakeholder } from "@/lib/journal/queries";
import { PROCESS_STATUS_LABEL, STAKEHOLDER_TYPE_LABEL, VISIBILITY_LABEL } from "@/lib/journal/labels";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { ConfirmSubmit } from "@/components/journal/ConfirmSubmit";
import { EntryRow } from "@/components/journal/EntryCard";
import { StakeholderForm } from "@/components/journal/StakeholderForm";
import { Badge, Card, DomainChip, EmptyState, List, MetaList, PageHeader, Section, buttonClasses } from "@/components/ui";
import { deleteStakeholderAction, updateStakeholderAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Interesariusz" };

export default async function StakeholderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const [s, options] = await Promise.all([getStakeholder(user, id), getJournalFormOptions(user)]);
  if (!s) notFound();

  const meta = [
    { label: "Typ", value: STAKEHOLDER_TYPE_LABEL[s.type] },
    { label: "Funkcja / rola", value: s.role ?? "—" },
    { label: "Organizacja", value: s.organization ?? "—" },
    {
      label: "Poseł",
      value: s.mp ? (
        <Link href={`/ludzie/${s.mp.sejmId}`} className="text-accent-text hover:underline">
          {s.mp.firstLastName}
          {s.mp.club ? ` (${s.mp.club})` : ""}
        </Link>
      ) : (
        "—"
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/ludzie/ekosystem", label: "Ekosystem" }}
        eyebrow={
          <span className="inline-flex flex-wrap items-center gap-2 normal-case tracking-normal">
            <Badge>{STAKEHOLDER_TYPE_LABEL[s.type]}</Badge>
            {!s.active && <Badge tone="warning">Archiwalny</Badge>}
            {staff && <span className="text-xs text-muted">{VISIBILITY_LABEL[s.visibility]}</span>}
          </span>
        }
        title={s.name}
        actions={
          staff ? (
            <>
              <Link href={`/dziennik?interesariusz=${s.id}#nowy-wpis`} className={buttonClasses({ variant: "primary" })}>
                <NotebookPen size={15} aria-hidden="true" />
                Dodaj działanie
              </Link>
              <form action={deleteStakeholderAction}>
                <input type="hidden" name="id" value={s.id} />
                <ConfirmSubmit
                  message="Usunąć interesariusza? Wpisy w dzienniku zostaną, stracą tylko powiązanie."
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
        <MetaList items={meta} className="lg:grid-cols-4" />
        {(s.email || s.phone || s.website) && (
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4 text-[0.8125rem]">
            {s.email && (
              <a href={`mailto:${s.email}`} className="inline-flex items-center gap-1.5 text-accent-text hover:underline">
                <Mail size={14} aria-hidden="true" />
                {s.email}
              </a>
            )}
            {s.phone && (
              <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-secondary hover:underline">
                <Phone size={14} aria-hidden="true" />
                {s.phone}
              </a>
            )}
            {s.website && (
              <a href={s.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-secondary hover:underline">
                Strona / profil
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
        {(s.domains.length > 0 || (s.clients && s.clients.length > 0)) && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {s.domains.map((d) => (
              <DomainChip key={d.id} name={d.name} color={d.color} href={`/ludzie/ekosystem?dziedzina=${d.slug}`} />
            ))}
            {s.clients &&
              s.clients.map((c) => (
                <Link key={c.id} href={`/klienci/${c.slug}`}>
                  <Badge tone="accent">{c.name}</Badge>
                </Link>
              ))}
          </div>
        )}
        {staff && s.notes && (
          <div className="mt-4 rounded-md border border-border bg-sunken/60 p-3 text-sm whitespace-pre-line text-secondary">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Notatki wewnętrzne</p>
            {s.notes}
          </div>
        )}
      </Card>

      <Section title="Działania i spotkania" description="Wpisy z dziennika agencji powiązane z interesariuszem.">
        {s.entries.length === 0 ? (
          <EmptyState compact title="Brak wpisów" description={staff ? "Dodaj działanie, np. protest, wypowiedź, spotkanie." : undefined} />
        ) : (
          <List>
            {s.entries.map((e) => (
              <EntryRow key={e.id} entry={e} showVisibility={staff} />
            ))}
          </List>
        )}
      </Section>

      {s.processes.length > 0 && (
        <Section title="Procesy">
          <List>
            {s.processes.map((p) => (
              <li key={p.id} className="px-4 py-3 sm:px-5">
                <Link href={`/procesy/${p.id}`} className="font-medium text-accent-text hover:underline">
                  {p.title}
                </Link>{" "}
                <span className="text-sm text-muted">
                  — {p.region}, {PROCESS_STATUS_LABEL[p.status]}
                </span>
              </li>
            ))}
          </List>
        </Section>
      )}

      {staff && options && (
        <Section id="edycja" title="Edycja">
          <Card>
            <StakeholderForm
              mode="edit"
              action={updateStakeholderAction}
              options={toEntryFormOptions(options)}
              defaults={{
                id: s.id,
                type: s.type,
                name: s.name,
                role: s.role ?? "",
                organization: s.organization ?? "",
                email: s.email ?? "",
                phone: s.phone ?? "",
                website: s.website ?? "",
                notes: (typeof s.notes === "string" ? s.notes : "") ?? "",
                mpId: s.mp?.id ?? null,
                visibility: s.visibility,
                active: s.active,
                domainIds: s.domains.map((d) => d.id),
                clientIds: s.clients ? s.clients.map((c) => c.id) : [],
              }}
            />
          </Card>
        </Section>
      )}
    </div>
  );
}
