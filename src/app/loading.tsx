import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie przeglądu…">
      <Skeleton className="h-[360px] w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[112px] rounded-lg" />
        ))}
      </div>
      <SkeletonRows count={5} />
    </LoadingRegion>
  );
}
