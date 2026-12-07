import { NextRequest, NextResponse } from "next/server";
import { isTakenDownAccount } from "@/core/dmca-accounts";

/**
 * Where an account name sits in a URL. Any path segment that starts with "@"
 * (or "%40") names an account: `/@name...`, `/<category>/@name/...` with its
 * agent and edit forms. The internal routes the next.config rewrites point at
 * answer when requested directly and take the name without the "@".
 */
const AT_SEGMENT = /^(?:@|%40)/i;
const BARE_NAME_PATHS = [
  /^\/profile\/([^/]+)/i,
  /^\/entry\/[^/]+\/([^/]+)/i,
  /^\/waves\/([^/]+)/i,
  /^\/feed\/feed\/([^/]+)/i,
  /^\/publish\/entry\/([^/]+)/i
];

function namesIn(path: string): string[] {
  const names = path.split("/").filter((segment) => AT_SEGMENT.test(segment));
  for (const re of BARE_NAME_PATHS) {
    const match = re.exec(path);
    if (match) names.push(match[1]);
  }
  return names;
}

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
  const listed = namesIn(request.nextUrl.pathname).some((name) => {
    try {
      return isTakenDownAccount(decodeURIComponent(name));
    } catch {
      return false;
    }
  });
  if (!listed) return null;
  // A fresh URL: a clone keeps the request's trailing slash and query.
  return NextResponse.rewrite(new URL("/taken-down", request.url));
}
