import { LoadingRegion, SkeletonCards, SkeletonHeader } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie komisji…">
      <SkeletonHeader />
      <SkeletonCards count={9} className="xl:grid-cols-3" />
    </LoadingRegion>
  );
}
