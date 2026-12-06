// A typed client for games-api's /v1/raidstead routes. The server decides
// every result; these are the shapes it answers with.

import type { BossKind, BuildingId } from "./art";

export type AttackType = "ink" | "signal" | "forge";
export type PowerId = "double" | "keen" | "breaker" | "wind";
export const POWERS: PowerId[] = ["double", "keen", "breaker", "wind"];

export interface Calendar { season: number; day: number; week: number; resting: boolean; startsAt: string; nextDayAt: string }
/// The public calendar also carries the server's clock (ms), when the server sends it.
export type SeasonCalendar = Calendar & { now?: number };
/// From seasons played and pests chased off; no effect on play (newer servers only).
export const RANKS = ["recruit", "raider", "veteran", "warden", "legend"] as const;
export type Rank = (typeof RANKS)[number];
export interface Account { name: string; karma: number; shards: number; kills: number; scouts: number; badges: string[]; rank?: Rank }
export const LEAGUES = ["small", "medium", "large"] as const;
export type League = (typeof LEAGUES)[number];
export interface Trophy { season: number; community: string; title: string; kills: number; rank: number; league: League }
export interface Raider { account: string; damage: number; attacks: number }
/// One member of the player's alliance: the caller first, then by this week's attacks (newer servers only).
export interface RosterRow { account: string; rank: Rank; hitToday: boolean; attacks: number }
/// A line of town news: an overnight trick, a kill, the war chest. `kind` names what
/// happened (`text` is the same in plain English, for a kind the page does not know).
/// `seq` numbers an alliance's lines in the order they were written.
export interface Note { day: number; text: string; seq?: number; kind?: string; n?: number; what?: string; who?: string }
export interface Boss {
  kind: BossKind; hp: number; maxHp: number; alive: boolean; phase: number; gnats: number; waspHp: number;
  /// Chased off this week. A boss that is neither alive nor killed got away.
  killed?: boolean;
  weakness: AttackType | null;
  /// Which weakness the boss is on: grows with every shift, Queen reshuffle, day
  /// and season. Answers arrive in any order; the higher version is the newer one.
  /// Older servers do not send it.
  weaknessVersion?: number;
  /// Hits waiting on one twin for the other to be hit, until `until` on the server's clock.
  echo: { side: 0 | 1; by: string; until: number; hits?: number } | null;
  reshuffleAt: number | null;
}
export interface Alliance {
  community: string; title: string; week: number; boss: Boss;
  /// How many members it has and the league that puts it in (newer servers only).
  members?: number; league?: League;
  town: Record<BuildingId, number>; mats: number; web: BuildingId | null; webTalk: string[];
  chest: number; chestGoal: number; buffToday: boolean; kills: number; raiders: Raider[];
  notes: Note[];
  /// Players from other alliances who helped hit this alliance's pest this week (newer servers only).
  helpers?: Helper[];
  /// The alliance's members, for the team list (newer servers only).
  roster?: RosterRow[];
  /// When the war chest's +1 damage ends, on the server's clock.
  buffUntil?: number | null;
  /// The chest filled with no pest in town: it is kept and opens for the next one.
  buffKept?: boolean;
  /// What was left of a paying chest when its pest was chased off (ms): it runs
  /// on once the next pest is in town.
  buffLeft?: number | null;
}
export interface Member {
  energy: number; maxEnergy: number; scoutsLeft: number; rallied: boolean; quests: string[];
  powers: PowerId[]; equipped: PowerId[]; slots: number; attackDays: number;
  /// A scout costs nothing right now (the wasp is in town).
  scoutFree?: boolean;
  /// Days in a row the player has raided, and their best run (newer servers only).
  streak?: number;
  streakBest?: number;
  /// This raid week's one forgiven missed day is already used.
  freeDayUsed?: boolean;
}
/// `now` is the server's clock (ms) when it answered: the times in a state are read by it.
export interface State { calendar: Calendar; now?: number; account: Account; trophies: Trophy[]; alliance: Alliance | null; member: Member | null }

export type AttackResult = { energy: number; hp: number; maxHp: number } & (
  | { hit: "gnat"; cleared: number; gnatsLeft: number }
  | { hit: "wasp"; dodged: boolean; waspHp: number }
  | { hit: "echo"; side: 0 | 1 }
  | { hit: "boss"; damage: number; weak: boolean; paired: { by: string; damage: number; hits?: number } | null; killed: boolean; phaseShift: boolean; gnatsSpawned: number; waspArrived: boolean; weakness?: AttackType; weaknessVersion?: number }
);
export interface Helper { account: string; damage: number }
/// Another alliance still fighting its pest, which the player can help once their own is gone.
export interface HelpTarget { community: string; title: string; league: League; kind: string; hp: number; maxHp: number; raiders: number; helpLeft: number }
export interface HelpAttackResult { damage: number; hp: number; maxHp: number; energy: number; helpLeft: number; badge: "helper" | null }
export interface ScoutResult { weakness: AttackType; weaknessVersion?: number; tomorrow?: AttackType; scoutsLeft: number }
export interface Session { token: string; account: string; expiresAt: string }
/// `players` (members playing this season) and `lastSeason` (who played last season)
/// come from newer servers only.
export interface Community { name: string; title: string; players?: number; lastSeason?: number }
/// An alliance that chased off its pest in a given week: `killSecs` from the week's
/// start to the kill, `raiders` the members who attacked that week.
export interface WeekKill { community: string; title: string; league: League; killSecs: number; raiders: number; members: number; helpers?: Helper[] }
export interface WeekKills { season: number; week: number; kills: WeekKill[] }
export interface LeaderRow { community: string; title: string; members: number; kills: number; damage: number; league: string; score?: number; killSecs?: number }

/// The festival pest on the quiet days between seasons (days 29 and 30): one pest
/// shared by every town, hit with its own energy. `canPlay`: the player attacked
/// this season, so may hit it too.
export interface Festival {
  season: number; kind: string; hp: number; maxHp: number; chasedOff: boolean;
  /// the alliances that did the most festival damage, most first
  top: { community: string; title: string; damage: number }[];
  energy: number; maxEnergy: number; myDamage: number; canPlay: boolean;
}
/// A festival hit: the festival as it is now, this hit's damage, and the badge a first hit earns.
export type FestivalHit = Festival & { damage: number; badge?: "festival" | null };
/// One player's season, for Season Wrapped, as the server sends it. `lastHits` and
/// `builds` are null for seasons before they were counted. `badges`: the ids earned
/// (a count from some servers). `rank`: the alliance's place in its league; tied
/// alliances share one.
export interface Wrapped {
  season: number; account: string;
  alliance: { community: string; title: string; league: League; rank: number } | null;
  attacks: number; damage: number; daysPlayed: number; kills: number; lastHits: number | null;
  builds: number | null; bestStreak: number; badges: number | string[];
}

export class RaidsteadError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "RaidsteadError";
  }
}

export interface ApiOptions {
  base: string;
  /// The game session token, if any.
  token: () => string | null;
  fetch?: typeof fetch;
}

export function createApi(opts: ApiOptions) {
  const f = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown, auth = true): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    const token = auth ? opts.token() : null;
    if (token) headers.authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await f(opts.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new RaidsteadError(0, "offline", "Could not reach the game server.");
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const { error, message, ...extra } = json;
      throw new RaidsteadError(res.status, typeof error === "string" ? error : "error", typeof message === "string" ? message : res.statusText, extra);
    }
    return json as T;
  }
  return {
    session: (proof: string) => call<Session>("POST", "/v1/raidstead/session", { proof }, false),
    signOut: () => call<{ ok: true }>("DELETE", "/v1/raidstead/session"),
    state: () => call<State>("GET", "/v1/raidstead/state"),
    communities: () => call<{ communities: Community[] }>("GET", "/v1/raidstead/communities"),
    join: (community: string) => call<State>("POST", "/v1/raidstead/join", { community }),
    scout: () => call<ScoutResult>("POST", "/v1/raidstead/scout"),
    attack: (type: AttackType, side: 0 | 1 = 0) => call<AttackResult>("POST", "/v1/raidstead/attack", { type, side }),
    help: () => call<{ targets: HelpTarget[] }>("GET", "/v1/raidstead/help"),
    helpAttack: (community: string, type: AttackType) => call<HelpAttackResult>("POST", "/v1/raidstead/help/attack", { community, type }),
    rally: (key: string) => call<{ applied: { energy: number }; balance: number }>("POST", "/v1/raidstead/rally", { key }),
    chest: (key: string) => call<{ applied: { chest: number; filled: boolean; buffUntil?: number | null; kept?: boolean }; balance: number }>("POST", "/v1/raidstead/chest", { key }),
    quests: () => call<{ claimed: string[]; quests: string[]; energy: number }>("POST", "/v1/raidstead/quests"),
    build: (building: BuildingId) => call<{ stage: number; cost: number; finished: boolean; mats: number }>("POST", "/v1/raidstead/build", { building }),
    talk: () => call<{ cleared: boolean; talkers: string[] }>("POST", "/v1/raidstead/talk"),
    powers: (power: PowerId, action: "craft" | "equip" | "unequip") => call<{ powers: PowerId[]; equipped: PowerId[]; slots: number }>("POST", "/v1/raidstead/powers", { power, action }),
    festival: () => call<Festival>("GET", "/v1/raidstead/festival"),
    festivalAttack: (type: AttackType) => call<FestivalHit>("POST", "/v1/raidstead/festival/attack", { type }),
    // the player's own totals; without a season, the current one
    wrapped: (season?: number) => call<Wrapped>("GET", `/v1/raidstead/wrapped${season ? `?season=${season}` : ""}`),
    // `fresh`: past any cached copy (the answer may be cached for a minute)
    calendar: (fresh = false) => call<SeasonCalendar>("GET", `/v1/raidstead/calendar${fresh ? `?at=${Date.now()}` : ""}`, undefined, false),
    // one league only, when `league` is given
    leaderboard: ({ season, league }: { season?: number; league?: League } = {}) => {
      const q = [season ? `season=${season}` : "", league ? `league=${league}` : ""].filter(Boolean).join("&");
      return call<{ season: number; alliances: LeaderRow[] }>("GET", `/v1/raidstead/leaderboard${q ? `?${q}` : ""}`, undefined, false);
    },
    // the kills of one week; without one, the server's last finished week
    week: ({ season, week }: { season?: number; week?: number } = {}) => {
      const q = [season ? `season=${season}` : "", week ? `week=${week}` : ""].filter(Boolean).join("&");
      return call<WeekKills>("GET", `/v1/raidstead/week${q ? `?${q}` : ""}`, undefined, false);
    },
  };
}
export type RaidsteadApi = ReturnType<typeof createApi>;

/// A fresh key for one Points spend; the same key on a retry is the same spend.
export function spendKey(): string {
  const b = new Uint8Array(15);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
