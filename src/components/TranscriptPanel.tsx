"use client";

import { useActionState, useRef, useState } from "react";
import { FileText, Pencil, Sparkles, Upload, X } from "lucide-react";
import {
  saveSittingTranscript,
  transcribeSittingAudio,
  type TranscribeState,
} from "@/app/komisje/[code]/actions";
import { buttonClasses } from "./ui/Button";
import { FormMessage, Textarea } from "./ui/Input";

const initialState: TranscribeState = {};

export function TranscriptPanel({
  sittingId,
  transcript,
  transcriptionConfigured,
}: {
  sittingId: string;
  transcript: string | null;
  transcriptionConfigured: boolean;
}) {
  const [state, formAction, pending] = useActionState(transcribeSittingAudio, initialState);
  const [editing, setEditing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaId = `transcript-${sittingId}`;

  return (
    <div className="mt-4 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary">
          <FileText size={14} aria-hidden="true" />
          Transkrypcja
          {transcript && (
            <span className="tnum font-normal text-muted">· {transcript.length.toLocaleString("pl-PL")} znaków</span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
          className={buttonClasses({ variant: "ghost", size: "sm" })}
        >
          {editing ? <X size={14} aria-hidden="true" /> : <Pencil size={14} aria-hidden="true" />}
          {editing ? "Zamknij edycję" : transcript ? "Edytuj / dodaj nagranie" : "Dodaj transkrypcję"}
        </button>
      </div>

      {!editing && transcript && (
        <details className="mt-2 rounded-md border border-border bg-sunken/50 px-3 py-2">
          <summary className="text-sm font-medium text-foreground">Pokaż tekst</summary>
          <p className="mt-2 max-h-96 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-secondary">
            {transcript}
          </p>
        </details>
      )}

      {editing && (
        <div className="mt-3 flex flex-col gap-4 rounded-lg border border-border bg-sunken/40 p-3 sm:p-4">
          <div>
            {transcriptionConfigured ? (
              <form
                action={(fd) => {
                  fd.set("sittingId", sittingId);
                  formAction(fd);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <label className="inline-flex min-w-0 max-w-full flex-1 items-center gap-2 text-xs text-secondary">
                  <Upload size={14} aria-hidden="true" className="shrink-0" />
                  <span className="sr-only">Plik nagrania</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    name="file"
                    accept="audio/*,video/mp4,video/webm"
                    required
                    className="min-w-0 max-w-full text-xs file:mr-2 file:rounded-md file:border file:border-border file:bg-surface file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pending}
                  aria-busy={pending}
                  className={buttonClasses({ variant: "primary", size: "sm" })}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {pending ? "Transkrybowanie…" : "Transkrybuj plik (AI)"}
                </button>
              </form>
            ) : (
              <p className="text-xs leading-relaxed text-muted">
                Automatyczna transkrypcja (Whisper) nie jest skonfigurowana — brak zmiennej środowiskowej{" "}
                <code className="rounded bg-surface px-1 font-mono text-[0.6875rem] text-secondary">OPENAI_API_KEY</code>.
                Możesz nadal wkleić gotowy tekst poniżej.
              </p>
            )}
            {pending && (
              <p className="mt-2 text-xs text-muted" role="status">
                To może potrwać kilka minut przy dłuższych nagraniach — nie zamykaj strony.
              </p>
            )}
            {state.error && <FormMessage className="mt-2 text-xs">{state.error}</FormMessage>}
            {state.success && (
              <FormMessage tone="success" className="mt-2 text-xs">
                Dodano transkrypcję fragmentu poniżej tekstu.
              </FormMessage>
            )}
            {transcriptionConfigured && (
              <p className="mt-2 text-[0.6875rem] text-muted">
                Nagranie dłuższe niż ok. 25 MB? Podziel je na fragmenty i wgraj po kolei — każdy zostanie dopisany do
                transkrypcji.
              </p>
            )}
          </div>

          <form action={saveSittingTranscript} className="flex flex-col gap-2">
            <input type="hidden" name="sittingId" value={sittingId} />
            <label htmlFor={textareaId} className="text-[0.8125rem] font-medium text-secondary">
              Pełny tekst transkrypcji (edytowalny ręcznie)
            </label>
            <Textarea
              id={textareaId}
              name="transcript"
              defaultValue={transcript ?? ""}
              rows={8}
              placeholder="Wklej gotowy tekst transkrypcji albo popraw wynik AI powyżej…"
            />
            <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm", className: "self-start" })}>
              Zapisz tekst
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
