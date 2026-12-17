import { ReadingListLoading } from "@/features/shared/reading-layout/reading-list-loading";

// Leaf boundary, like the other profile tabs (see insights/loading.tsx for why
// the profile route has none of its own). The recap renders no post bodies,
// so a boundary here holds back nothing the shell should carry.
export default function RecapLoading() {
  return <ReadingListLoading />;
}
