import { NextRequest } from "next/server";
import { renderRecapShareCard } from "@/features/recap/share-card";
import { isRecapYear } from "@/features/recap/season";

const ACCOUNT = /^[a-z][a-z0-9.-]{2,15}$/;

export async function GET(request: NextRequest, { params }: { params: Promise<{ username: string; year: string }> }) {
  const { username, year } = await params;
  let account = "";
  try {
    account = decodeURIComponent(username).replace(/^@/, "").toLowerCase();
  } catch {
    // a stray "%" is no account name
  }
  const y = Number(year);
  if (!ACCOUNT.test(account) || !/^\d{4}$/.test(year) || !isRecapYear(y)) {
    return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  }
  const format = request.nextUrl.searchParams.get("format") === "story" ? "story" : "feed";
  return renderRecapShareCard(account, y, format);
}
