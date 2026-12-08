import { LoadingRegion, Skeleton, SkeletonHeader, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie posiedzeń…">
      <SkeletonHeader />
      <Skeleton className="h-20 w-full rounded-lg" />
      <SkeletonRows count={6} />
    </LoadingRegion>
  );
}
