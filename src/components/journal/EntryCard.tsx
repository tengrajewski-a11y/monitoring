import Link from "next/link";
import { Camera, Lock, MapPin, Share2 } from "lucide-react";
import type { JournalEntryType, RecordVisibility } from "@/generated/prisma/enums";
import { Badge, DomainChip } from "@/components/ui";
import { JOURNAL_TYPE_LABEL, JOURNAL_TYPE_TONE, VISIBILITY_LABEL } from "@/lib/journal/labels";
import { excerpt } from "@/lib/journal/text";

const dateTimeFmt = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Warsaw",
});

export function formatEntryDate(d: Date): string {
  return dateTimeFmt.format(d);
}

export type EntryCardData = {
  id: string;
  type: JournalEntryType;
  title: string;
  body: string | null;
  occurredAt: Date;
  place: string | null;
  visibility: RecordVisibility;
  tags?: string[];
  domains?: { id: string; slug: string; name: string; color: string }[];
  attachments?: { id: string }[];
  mps?: { id: string; firstLastName: string; club: string | null }[];
  stakeholders?: { id: string; name: string }[];
  clients?: { id: string; name: string }[] | false;
  _count?: { attachments: number };
};

/** Znacznik typu wpisu + widoczności (dla zespołu). */
export function EntryBadges({
  type,
  visibility,
  showVisibility,
}: {
  type: JournalEntryType;
  visibility: RecordVisibility;
  showVisibility: boolean;
}) {
  return (
    <>
      <Badge tone={JOURNAL_TYPE_TONE[type]}>{JOURNAL_TYPE_LABEL[type]}</Badge>
      {showVisibility && (
        <span className="inline-flex items-center gap-1 text-xs text-muted" title={VISIBILITY_LABEL[visibility]}>
          {visibility === "SHARED" ? <Share2 size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}
          {VISIBILITY_LABEL[visibility]}
        </span>
      )}
    </>
  );
}

/** Wiersz wpisu dziennika na listach (dziennik, karta klienta, interesariusz, proces). */
export function EntryRow({ entry, showVisibility }: { entry: EntryCardData; showVisibility: boolean }) {
  const photos = entry._count?.attachments ?? entry.attachments?.length ?? 0;
  const people = [...(entry.mps ?? []).map((m) => m.firstLastName), ...(entry.stakeholders ?? []).map((s) => s.name)];
  const text = excerpt(entry.body, 240);
  return (
    <li>
      <Link
        href={`/dziennik/${entry.id}`}
        className="group flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-sunken/70 sm:px-5"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <EntryBadges type={entry.type} visibility={entry.visibility} showVisibility={showVisibility} />
          <time dateTime={entry.occurredAt.toISOString()} className="tnum">
            {formatEntryDate(entry.occurredAt)}
          </time>
          {entry.place && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin size={12} aria-hidden="true" />
              <span className="truncate">{entry.place}</span>
            </span>
          )}
          {photos > 0 && (
            <span className="inline-flex items-center gap-1">
              <Camera size={12} aria-hidden="true" />
              {photos}
            </span>
          )}
        </div>
        <p className="text-[0.9375rem] font-semibold leading-snug text-foreground group-hover:underline">{entry.title}</p>
        {text && text !== entry.title && <p className="line-clamp-2 text-[0.8125rem] leading-relaxed text-muted">{text}</p>}
        {(people.length > 0 || (entry.domains?.length ?? 0) > 0 || (entry.tags?.length ?? 0) > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {entry.domains?.map((d) => <DomainChip key={d.id} name={d.name} color={d.color} size="xs" />)}
            {people.slice(0, 4).map((p) => (
              <span key={p} className="text-xs text-secondary">
                {p}
              </span>
            ))}
            {people.length > 4 && <span className="text-xs text-muted">+{people.length - 4}</span>}
            {entry.tags?.slice(0, 5).map((t) => (
              <span key={t} className="text-xs text-muted">
                #{t}
              </span>
            ))}
            {entry.clients &&
              entry.clients.map((c) => (
                <Badge key={c.id} className="h-5 text-[0.6875rem]">
                  {c.name}
                </Badge>
              ))}
          </div>
        )}
      </Link>
    </li>
  );
}

/** Miniatury zdjęć wpisu (pliki przez /api/zalaczniki/[id] — sprawdzenie sesji i widoczności). */
export function AttachmentGallery({
  attachments,
  deleteAction,
}: {
  attachments: { id: string; originalName: string }[];
  deleteAction?: (formData: FormData) => Promise<void>;
}) {
  if (attachments.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {attachments.map((a) => (
        <li key={a.id} className="group relative overflow-hidden rounded-md border border-border bg-sunken">
          <a href={`/api/zalaczniki/${a.id}`} target="_blank" rel="noopener" className="block aspect-[4/3]">
            {/* eslint-disable-next-line @next/next/no-img-element -- plik prywatny z uwierzytelnionego Route Handlera */}
            <img
              src={`/api/zalaczniki/${a.id}`}
              alt={a.originalName}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </a>
          {deleteAction && (
            <form action={deleteAction} className="absolute right-1.5 top-1.5">
              <input type="hidden" name="attachmentId" value={a.id} />
              <button
                type="submit"
                className="rounded-md bg-surface/90 px-2 py-1 text-xs font-medium text-danger shadow-xs hover:bg-surface"
                aria-label={`Usuń zdjęcie ${a.originalName}`}
              >
                Usuń
              </button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}
