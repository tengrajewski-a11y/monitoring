import { LoadingRegion, Skeleton, SkeletonHeader, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie monitoringu…">
      <SkeletonHeader />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-11 w-full" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-32 shrink-0 rounded-full" />
          ))}
        </div>
      </div>
      <SkeletonRows count={8} />
    </LoadingRegion>
  );
}
