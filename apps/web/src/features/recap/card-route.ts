import { renderRecapShareCard, type RecapCardFormat } from "./share-card";
import { isRecapYear } from "./season";

const ACCOUNT = /^[a-z][a-z0-9.-]{2,15}$/;

/** Shared by the card routes: validates the account and year, then draws the card. */
export async function serveRecapCard(username: string, year: string, format: RecapCardFormat): Promise<Response> {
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
  return renderRecapShareCard(account, y, format);
}
