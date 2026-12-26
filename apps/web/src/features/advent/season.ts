// The Advent Calendar follows the date alone: no flag and no deploy turns it
// on or off. All times are UTC, the clock the doors and draws run on.

export const ADVENT_SEASON = 2026;
/// The page, nav item and feed banner show themselves from here (a teaser)...
export const ADVENT_SHOW_FROM = Date.UTC(2026, 10, 25);
/// ...the first door opens here...
export const ADVENT_FIRST_DOOR = Date.UTC(2026, 11, 1);
/// ...the season is over from here, the day after the grand draw: the page shows
/// its results and takes no more answers...
export const ADVENT_OVER_AT = Date.UTC(2026, 11, 26);
/// ...and the nav item and feed banner hide themselves a day later, once readers
/// had a full day to see the winners. The page stays up for anyone with its link:
/// the Waves link to it, and the results and draw checks are on it.
export const ADVENT_HIDE_AT = Date.UTC(2026, 11, 27);
export const ADVENT_DOORS = 24;

export type AdventPhase = "hidden" | "teaser" | "season";

export function adventPhase(now: number): AdventPhase {
  if (now < ADVENT_SHOW_FROM) return "hidden";
  return now < ADVENT_FIRST_DOOR ? "teaser" : "season";
}

/// Whether the season is over: the page only shows its results.
export function adventOver(now: number): boolean {
  return now >= ADVENT_OVER_AT;
}

/// Whether the nav item and the feed banner lead to the page now.
export function adventPromoted(now: number): boolean {
  return now >= ADVENT_SHOW_FROM && now < ADVENT_HIDE_AT;
}

/// The door that opens today (UTC), or null outside 1 to 24 December.
export function todayDoor(now: number): number | null {
  if (now < ADVENT_FIRST_DOOR) return null;
  const day = Math.floor((now - ADVENT_FIRST_DOOR) / 86_400_000) + 1;
  return day <= ADVENT_DOORS ? day : null;
}
