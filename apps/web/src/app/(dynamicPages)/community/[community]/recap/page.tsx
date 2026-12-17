import { Metadata, ResolvingMetadata } from "next";
import { generateCommunityMetadata } from "@/app/(dynamicPages)/community/[community]/_helpers";
import { CommunityRecap } from "@/features/recap/community-recap";
import { recapYears } from "@/features/recap/season";

interface Props {
  params: Promise<{ community: string }>;
}

export async function generateMetadata(props: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const { community } = await props.params;
  return generateCommunityMetadata(community, "recap");
}

export default async function CommunityRecapPage({ params }: Props) {
  const { community } = await params;
  return <CommunityRecap community={community} years={recapYears()} />;
}
