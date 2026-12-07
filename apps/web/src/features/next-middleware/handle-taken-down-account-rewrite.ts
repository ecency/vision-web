import { NextRequest, NextResponse } from "next/server";
import { isTakenDownAccount } from "@/core/dmca-accounts";

/**
 * Where an account name sits in a URL: the public `/@name...`, and the internal
 * routes the next.config rewrites point at, which answer when requested
 * directly and do not need the "@". The "@" may come percent-encoded.
 */
const ACCOUNT_PATHS = [
  /^\/(?:@|%40)([^/]+)(?:\/|$)/i,
  /^\/profile\/(?:@|%40)?([^/]+)(?:\/|$)/i,
  /^\/entry\/[^/]+\/(?:@|%40)?([^/]+)(?:\/|$)/i,
  /^\/waves\/(?:@|%40)?([^/]+)(?:\/|$)/i,
  /^\/feed\/feed\/(?:@|%40)?([^/]+)(?:\/|$)/i
];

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
  const path = request.nextUrl.pathname;
  const listed = ACCOUNT_PATHS.some((re) => {
    const match = re.exec(path);
    if (!match) return false;
    try {
      return isTakenDownAccount(decodeURIComponent(match[1]));
    } catch {
      return false;
    }
  });
  if (!listed) return null;
  // A fresh URL: a clone keeps the request's trailing slash and query.
  return NextResponse.rewrite(new URL("/taken-down", request.url));
}
