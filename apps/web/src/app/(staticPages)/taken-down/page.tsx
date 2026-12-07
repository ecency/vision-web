import i18next from "i18next";
import Link from "next/link";
import { Metadata } from "next";
import { initI18next } from "@/features/i18n";

// Every URL under a taken-down account's name is rewritten here by the
// middleware (#2242). The URL stays the account's; nothing of it is read.
export async function generateMetadata(): Promise<Metadata> {
  await initI18next();
  return { title: i18next.t("profile.taken-down-title"), robots: "noindex, nofollow" };
}

export default async function TakenDownPage() {
  // A cold server render may reach here before i18n has its resources.
  await initI18next();
  return (
    <div className="container mx-auto p-4 min-h-[60vh] flex flex-col items-center justify-center gap-4 text-center">
      <p className="text-lg">{i18next.t("profile.taken-down")}</p>
      <Link href="/" className="text-blue-dark-sky">
        {i18next.t("profile.taken-down-home")}
      </Link>
    </div>
  );
}
