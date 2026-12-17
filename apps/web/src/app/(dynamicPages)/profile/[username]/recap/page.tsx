import { Metadata } from "next";
import { generateProfileMetadata } from "../_helpers";
import { AccountRecapPage } from "@/features/recap/recap-page";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { prefetchQuery } from "@/core/react-query";
import { latestRecapYear, recapYearsSince } from "@/features/recap/season";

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
  const name = username.replace(/%40/g, "").replace(/^@/, "").toLowerCase();
  // the layout fetched the account under the same key (lowercase URLs): this reads that request's cache
  const account = await prefetchQuery(getAccountFullQueryOptions(name));
  return <AccountRecapPage username={name} year={latestRecapYear()} years={recapYearsSince(account?.created)} />;
}
