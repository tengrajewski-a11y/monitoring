import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { isStaffRole } from "@/lib/roles";
import { getJournalEntry, getJournalFormOptions } from "@/lib/journal/queries";
import { toEntryFormOptions } from "@/lib/journal/form-options";
import { PROCESS_STATUS_LABEL, STAKEHOLDER_TYPE_LABEL } from "@/lib/journal/labels";
import { toWarsawInput } from "@/lib/journal/text";
import { SOURCE_LABEL } from "@/lib/labels";
import { AttachmentGallery, EntryBadges, formatEntryDate } from "@/components/journal/EntryCard";
import { ConfirmSubmit } from "@/components/journal/ConfirmSubmit";
import { JournalEntryForm } from "@/components/journal/JournalEntryForm";
import { RichText } from "@/components/journal/RichText";
import { Badge, Card, DomainChip, MetaList, PageHeader, Section, buttonClasses } from "@/components/ui";
import { deleteAttachmentAction, deleteEntryAction, updateEntryAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Wpis dziennika" };

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default async function JournalEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const staff = isStaffRole(user.role);
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const [entry, options] = await Promise.all([getJournalEntry(user, id), getJournalFormOptions(user)]);
  if (!entry) notFound();

  const meta = [
    { label: "Data", value: formatEntryDate(entry.occurredAt) },
    { label: "Miejsce", value: entry.place ?? "—" },
    ...(staff && entry.author ? [{ label: "Dodał(a)", value: entry.author.name ?? entry.author.email }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: "/dziennik", label: "Dziennik agencji" }}
        eyebrow={
          <span className="inline-flex flex-wrap items-center gap-2 normal-case tracking-normal">
            <EntryBadges type={entry.type} visibility={entry.visibility} showVisibility={staff} />
          </span>
        }
        title={entry.title}
        actions={
          staff ? (
            <>
              <a href="#edycja" className={buttonClasses({ variant: "secondary" })}>
                <Pencil size={15} aria-hidden="true" />
                Edytuj
              </a>
              <form action={deleteEntryAction}>
                <input type="hidden" name="id" value={entry.id} />
                <ConfirmSubmit
                  message="Usunąć ten wpis wraz ze zdjęciami? Tej operacji nie można cofnąć."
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
        <MetaList items={meta} className="lg:grid-cols-3" />
        {entry.body && <RichText text={entry.body} className="mt-5 border-t border-border pt-4" />}
      </Card>

      {entry.attachments.length > 0 && (
        <Section title={`Zdjęcia (${entry.attachments.length})`}>
          <AttachmentGallery attachments={entry.attachments} deleteAction={staff ? deleteAttachmentAction : undefined} />
        </Section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(entry.domains.length > 0 || entry.tags.length > 0 || (entry.clients && entry.clients.length > 0)) && (
          <Card>
            <h2 className="text-sm font-semibold text-foreground">Powiązania</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {entry.domains.map((d) => (
                <DomainChip key={d.id} name={d.name} color={d.color} href={`/dziennik?dziedzina=${d.slug}`} />
              ))}
              {entry.tags.map((t) => (
                <Link key={t} href={`/dziennik?tag=${encodeURIComponent(t)}`} className="text-xs text-accent-text hover:underline">
                  #{t}
                </Link>
              ))}
            </div>
            {entry.clients && entry.clients.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {entry.clients.map((c) => (
                  <Link key={c.id} href={`/klienci/${c.slug}`}>
                    <Badge tone="accent">{c.name}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        )}

        {(entry.mps.length > 0 || entry.stakeholders.length > 0) && (
          <Card>
            <h2 className="text-sm font-semibold text-foreground">Osoby i organizacje</h2>
            <ul className="mt-3 flex flex-col gap-1.5 text-sm">
              {entry.mps.map((m) => (
                <li key={m.id}>
                  <Link href={`/ludzie/${m.sejmId}`} className="text-accent-text hover:underline">
                    {m.firstLastName}
                  </Link>{" "}
                  <span className="text-muted">— poseł{m.club ? ` (${m.club})` : ""}</span>
                </li>
              ))}
              {entry.stakeholders.map((s) => (
                <li key={s.id}>
                  <Link href={`/ludzie/ekosystem/${s.id}`} className="text-accent-text hover:underline">
                    {s.name}
                  </Link>{" "}
                  <span className="text-muted">— {STAKEHOLDER_TYPE_LABEL[s.type]}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {(entry.items.length > 0 || entry.processes.length > 0) && (
          <Card>
            <h2 className="text-sm font-semibold text-foreground">Legislacja i procesy</h2>
            <ul className="mt-3 flex flex-col gap-2 text-sm">
              {entry.processes.map((p) => (
                <li key={p.id}>
                  <Link href={`/procesy/${p.id}`} className="text-accent-text hover:underline">
                    {p.title}
                  </Link>{" "}
                  <span className="text-muted">— proces ({PROCESS_STATUS_LABEL[p.status]})</span>
                </li>
              ))}
              {entry.items.map((i) => (
                <li key={i.id}>
                  <Link href={`/monitoring/${i.id}`} className="text-accent-text hover:underline">
                    {i.title}
                  </Link>{" "}
                  <span className="text-muted">— {SOURCE_LABEL[i.source] ?? i.source}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {entry.links.length > 0 && (
          <Card>
            <h2 className="text-sm font-semibold text-foreground">Linki</h2>
            <ul className="mt-3 flex flex-col gap-1.5 text-sm">
              {entry.links.map((l) => (
                <li key={l} className="min-w-0">
                  <a
                    href={l}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex max-w-full items-center gap-1 text-accent-text hover:underline"
                  >
                    <span className="truncate">{hostOf(l)}</span>
                    <ArrowUpRight size={13} aria-hidden="true" className="shrink-0" />
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {staff && options && (
        <Section id="edycja" title="Edycja wpisu" description="Nowe zdjęcia są dopisywane do istniejących.">
          <Card>
            <JournalEntryForm
              mode="edit"
              action={updateEntryAction}
              options={toEntryFormOptions(options)}
              defaults={{
                id: entry.id,
                type: entry.type,
                title: entry.title,
                body: entry.body ?? "",
                occurredAt: toWarsawInput(entry.occurredAt),
                place: entry.place ?? "",
                links: entry.links.join("\n"),
                tags: entry.tags.join(", "),
                visibility: entry.visibility,
                domainIds: entry.domains.map((d) => d.id),
                clientIds: entry.clients ? entry.clients.map((c) => c.id) : [],
                mpIds: entry.mps.map((m) => m.id),
                stakeholderIds: entry.stakeholders.map((s) => s.id),
                processIds: entry.processes.map((p) => p.id),
                itemLinks: entry.items.map((i) => `/monitoring/${i.id}`).join(" "),
              }}
            />
          </Card>
        </Section>
      )}
    </div>
  );
}
