import { LoadingRegion, Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie pozycji…">
      <Skeleton className="h-4 w-28" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="rounded-lg border border-border bg-surface p-7">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="mt-5 h-7 w-full" />
          <Skeleton className="mt-2 h-7 w-2/3" />
          <Skeleton className="mt-5 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-5/6" />
        </div>
        <Skeleton className="h-64 rounded-lg" />
      </div>
    </LoadingRegion>
  );
}
