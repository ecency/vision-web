import { Metadata } from "next";
import { generateProfileMetadata } from "../_helpers";
import { AccountRecapPage } from "@/features/recap/recap-page";
import { latestRecapYear, recapYears } from "@/features/recap/season";

interface Props {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return generateProfileMetadata(username.replace(/%40/g, "").replace(/^@/, ""), "recap");
}

/** The profile's Recap tab: the latest year, with chips for the earlier ones. */
export default async function RecapTabPage({ params }: Props) {
  const { username } = await params;
  return (
    <AccountRecapPage
      username={username.replace(/%40/g, "").replace(/^@/, "").toLowerCase()}
      year={latestRecapYear()}
      years={recapYears()}
    />
  );
}
