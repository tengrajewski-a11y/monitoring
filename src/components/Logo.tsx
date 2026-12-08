import { Wordmark } from "./brand/Brand";

/** Znak aplikacji (wordmark Omnitoring) jako link do przeglądu. Zob. `components/brand`. */
export function Logo({ className = "" }: { className?: string }) {
  return <Wordmark href="/" size="sm" className={className} />;
}
