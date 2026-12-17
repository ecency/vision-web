import { Metadata } from "next";
import { notFound } from "next/navigation";
import i18next from "i18next";
import defaults from "@/defaults";
import { initI18next } from "@/features/i18n";
import { AccountRecapPage } from "@/features/recap/recap-page";
import { recapCardUrl } from "@/features/recap/urls";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { prefetchQuery } from "@/core/react-query";
import { isRecapYear, recapYearsSince } from "@/features/recap/season";

interface Props {
  params: Promise<{ username: string; year: string }>;
}

const name = (username: string) => username.replace(/%40/g, "").replace(/^@/, "").toLowerCase();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, year } = await params;
  await initI18next();
  const account = name(username);
  const title = i18next.t("recap.page-title", { name: account, year });
  const url = `${defaults.base}/@${account}/recap/${year}`;
  const image = `${defaults.base}${recapCardUrl(account, Number(year), "feed")}`;
  return {
    title,
    description: i18next.t("recap.page-description", { name: account, year }),
    alternates: { canonical: url },
    openGraph: { title, url, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, images: [image] }
  };
}

export default async function RecapYearPage({ params }: Props) {
  const { username, year } = await params;
  const y = Number(year);
  if (!/^\d{4}$/.test(year) || !isRecapYear(y)) notFound();
  const account = await prefetchQuery(getAccountFullQueryOptions(name(username)));
  return <AccountRecapPage username={name(username)} year={y} years={recapYearsSince(account?.created)} />;
}
