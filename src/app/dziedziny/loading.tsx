import { LoadingRegion, SkeletonCards, SkeletonHeader } from "@/components/ui";

export default function Loading() {
  return (
    <LoadingRegion label="Ładowanie dziedzin…">
      <SkeletonHeader />
      <SkeletonCards count={4} />
    </LoadingRegion>
  );
}
