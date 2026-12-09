"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { buttonClasses } from "@/components/ui";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const MAX_MB = 10;
const MAX_TOTAL_MB = 25;

type Preview = { url: string; name: string; size: number };

/**
 * Wybór zdjęć z podglądem (telefon: galeria lub aparat). Wstępna kontrola
 * rozmiaru/liczby po stronie przeglądarki — ostateczna walidacja (sygnatura
 * pliku, limity) jest na serwerze. Lista `accept` bez HEIC sprawia, że iOS
 * sam konwertuje zdjęcia do JPEG.
 */
export function ImagesInput({ name = "photos", max = 8 }: { name?: string; max?: number }) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  const onChange = () => {
    const files = Array.from(ref.current?.files ?? []);
    let problem: string | null = null;
    if (files.length > max) problem = `Najwyżej ${max} zdjęć naraz.`;
    const big = files.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) problem = `„${big.name}” ma ponad ${MAX_MB} MB.`;
    const total = files.reduce((s, f) => s + f.size, 0);
    if (total > MAX_TOTAL_MB * 1024 * 1024) problem = `Zdjęcia mają łącznie ponad ${MAX_TOTAL_MB} MB — dodaj je w kilku turach.`;
    if (problem && ref.current) {
      ref.current.value = "";
      setPreviews([]);
      setError(problem);
      return;
    }
    setError(null);
    setPreviews(files.map((f) => ({ url: URL.createObjectURL(f), name: f.name, size: f.size })));
  };

  const clear = () => {
    if (ref.current) ref.current.value = "";
    setPreviews([]);
    setError(null);
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className={buttonClasses({ variant: "secondary", className: "cursor-pointer" })}>
          <ImagePlus size={16} aria-hidden="true" />
          {previews.length ? `Zdjęcia: ${previews.length}` : "Dodaj zdjęcia"}
        </label>
        <input
          ref={ref}
          id={id}
          type="file"
          name={name}
          accept={ACCEPT}
          multiple
          onChange={onChange}
          className="sr-only"
        />
        {previews.length > 0 && (
          <button type="button" onClick={clear} className={buttonClasses({ variant: "ghost", size: "sm" })}>
            <X size={14} aria-hidden="true" />
            Wyczyść
          </button>
        )}
        <span className="text-xs text-muted">JPG, PNG, WebP, GIF · do {MAX_MB} MB</span>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      {previews.length > 0 && (
        <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {previews.map((p) => (
            <li key={p.url} className="aspect-square overflow-hidden rounded-md border border-border bg-sunken">
              {/* eslint-disable-next-line @next/next/no-img-element -- podgląd lokalnego pliku (blob:) */}
              <img src={p.url} alt={p.name} className="h-full w-full object-cover" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
