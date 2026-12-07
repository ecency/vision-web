import { NextRequest, NextResponse } from "next/server";
import { isTakenDownAccount } from "@/core/dmca-accounts";

/** `/@name...`, `/profile/@name...`, either with the "@" percent-encoded. */
const ACCOUNT_PATH = /^\/(?:profile\/)?(?:@|%40)([^/]+)(?:\/|$)/i;

/**
 * Every URL under a taken-down account's name shows one notice (#2242).
 *
 * This has to happen before routing. A profile layout that returned a notice
 * in place of its children would not be enough: Next still renders the page
 * segment and serializes it into the RSC payload, so the profile fields, the
 * dehydrated account query and every fetch behind them would still reach the
 * response. The rewrite keeps the URL and runs none of the profile routes.
 */
export function handleTakenDownAccountRewrite(request: NextRequest): NextResponse | null {
  const match = ACCOUNT_PATH.exec(request.nextUrl.pathname);
  if (!match) return null;
  let name: string;
  try {
    name = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!isTakenDownAccount(name)) return null;
  // A fresh URL: a clone keeps the request's trailing slash and query.
  return NextResponse.rewrite(new URL("/taken-down", request.url));
}
