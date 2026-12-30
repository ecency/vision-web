import { CONFIG, getBoundFetch } from "@/modules/core";
import { RecapApiError } from "./errors";
import { parseAccountRecap, parseCommunityRecap, parseRecapMeta, parseRecapRewards } from "./parse";
import type {
  AccountRecap,
  CommunityRecap,
  OwnerRecap,
  RecapResult,
  RecapUnavailableReason
} from "./types";

/**
 * Client for the year recap routes of the private API. The public reads take
 * no identity and are cached by the API for a few minutes. The owner's read
 * and the hide switch carry the HiveSigner access token as `code` in a POST
 * body; the API derives the account from it, so callers must supply a fresh
 * token (web: ensureValidToken).
 */

const REASONS: RecapUnavailableReason[] = ["hidden", "not_eligible", "too_few_posts", "not_found"];

const normalize = (name: string) => name.replace(/^@/, "").trim().toLowerCase();

/**
 * A post on the DMCA list is left out of a recap's top posts: unlike a feed, a
 * recap (and its share card and generated post) has no place for the notice
 * that stands in for a listed post elsewhere.
 */
function listed(author: string, permlink: string): boolean {
  const path = `@${author}/${permlink}`;
  return CONFIG.dmcaPatterns.includes(path) || CONFIG.dmcaPatternRegexes.some((regex) => regex.test(path));
}

async function body(response: Response): Promise<unknown> {
  return response.json().catch(() => undefined);
}

/** Why there is no recap: the API says it in a 404, any other failure is one to try again. */
function unavailableReason(response: Response, data: unknown): RecapUnavailableReason | undefined {
  const reason = response.status === 404 ? (data as { reason?: RecapUnavailableReason } | undefined)?.reason : undefined;
  return reason && REASONS.includes(reason) ? reason : undefined;
}

async function getPublic<T>(
  path: string,
  read: (recap: unknown) => T | null,
  year: number
): Promise<RecapResult<T>> {
  const fetchApi = getBoundFetch();
  const response = await fetchApi(`${CONFIG.privateApiHost}/private-api/recap/${path}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" }
  });
  const data = (await body(response)) as Record<string, unknown> | undefined;

  const reason = unavailableReason(response, data);
  if (reason) {
    return typeof data?.posts === "number"
      ? { status: "unavailable", reason, posts: data.posts }
      : { status: "unavailable", reason };
  }
  if (!response.ok) {
    throw new RecapApiError(`Recap request failed (${response.status})`, response.status);
  }
  const meta = parseRecapMeta(data?.meta, year);
  const recap = read(data?.recap);
  if (!meta || !recap) {
    throw new RecapApiError("Unexpected recap answer", response.status);
  }
  return { status: "ok", meta, recap };
}

/** A year recap of an account, as anyone may see it (no rewards, no Points). */
export function getRecapRequest(year: number, account: string): Promise<RecapResult<AccountRecap>> {
  const name = normalize(account);
  return getPublic(
    `${year}/${encodeURIComponent(name)}`,
    (recap) => {
      const parsed = parseAccountRecap(recap, name, year);
      return parsed && { ...parsed, topPosts: parsed.topPosts.filter((p) => !listed(name, p.permlink)) };
    },
    year
  );
}

/** A year recap of a community (hive-NNNNNN). */
export function getCommunityRecapRequest(
  year: number,
  community: string
): Promise<RecapResult<CommunityRecap>> {
  const name = normalize(community);
  return getPublic(
    `${year}/community/${encodeURIComponent(name)}`,
    (recap) => {
      const parsed = parseCommunityRecap(recap, name, year);
      return parsed && { ...parsed, topPosts: parsed.topPosts.filter((p) => !listed(p.author, p.permlink)) };
    },
    year
  );
}

async function postOwner(path: string, payload: Record<string, unknown>): Promise<unknown> {
  const fetchApi = getBoundFetch();
  const response = await fetchApi(`${CONFIG.privateApiHost}/private-api/recap/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await body(response);
  if (!response.ok) {
    throw new RecapApiError(
      `Recap request failed (${response.status})`,
      response.status,
      unavailableReason(response, data)
    );
  }
  return data;
}

/**
 * The owner's own recap for a year: the public figures plus rewards, the
 * Points split and whether it is hidden. `account` is the session's account,
 * checked against the answer so a session switch never shows another year.
 * Without a recap for the year it throws a RecapApiError with the `reason`.
 */
export async function getOwnerRecapRequest(code: string, year: number, account: string): Promise<OwnerRecap> {
  const data = (await postOwner("owner", { code, year })) as Record<string, unknown> | undefined;
  const name = normalize(account);
  const meta = parseRecapMeta(data?.meta, year);
  const parsed = parseAccountRecap(data?.recap, name, year);
  const recap = parsed && { ...parsed, topPosts: parsed.topPosts.filter((p) => !listed(name, p.permlink)) };
  const rewards = parseRecapRewards(data?.recap);
  if (!meta || !recap || !rewards || typeof data?.hidden !== "boolean") {
    throw new RecapApiError("Unexpected recap answer", 200);
  }
  return { meta, recap, rewards, hidden: data.hidden };
}

/** Hide or show the session account's recap of a year to visitors. */
export async function setRecapVisibilityRequest(
  code: string,
  year: number,
  hidden: boolean
): Promise<{ hidden: boolean }> {
  const data = (await postOwner("visibility", { code, year, hidden })) as Record<string, unknown> | undefined;
  if (typeof data?.hidden !== "boolean") {
    throw new RecapApiError("Unexpected recap answer", 200);
  }
  return { hidden: data.hidden };
}
