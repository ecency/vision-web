import { Metadata, ResolvingMetadata } from "next";
import { generateCommunityMetadata } from "@/app/(dynamicPages)/community/[community]/_helpers";
import { CommunityRecap } from "@/features/recap/community-recap";
import { prefetchQuery } from "@/core/react-query";
import { getCommunityCache } from "@/core/caches";
import { recapYearsSince } from "@/features/recap/season";

interface Props {
  params: Promise<{ community: string }>;
}

export async function generateMetadata(props: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const { community } = await props.params;
  return generateCommunityMetadata(community, "recap");
}

export default async function CommunityRecapPage({ params }: Props) {
  const { community } = await params;
  const data = await prefetchQuery(getCommunityCache(community));
  return <CommunityRecap community={community} years={recapYearsSince(data?.created_at)} />;
}
