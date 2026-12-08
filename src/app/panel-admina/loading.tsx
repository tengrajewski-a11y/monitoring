import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie…">
      <Skeleton className="h-40 w-full rounded-lg" />
      <SkeletonRows count={5} />
    </LoadingRegion>
  );
}
