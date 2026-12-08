import { LoadingRegion, SkeletonHeader, SkeletonRows } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie alertów…">
      <SkeletonHeader />
      <SkeletonRows count={8} />
    </LoadingRegion>
  );
}
