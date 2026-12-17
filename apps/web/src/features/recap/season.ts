/**
 * Which recap years exist and when the season is on. A year's recap opens in
 * its last days (the year so far) and is the latest until the next one opens.
 * Recaps go back to 2020, Hive's first year (it started on 20 March 2020).
 */
export const FIRST_RECAP_YEAR = 2020;
/** Hive's first year: its recap covers 20 March to 31 December. */
export const HIVE_FIRST_YEAR = 2020;
const OPENS = { month: 11, day: 15 }; // December 15 (months from 0)
const BANNER_UNTIL = { month: 0, day: 15 }; // January 15

export function latestRecapYear(now: Date = new Date()): number {
  const y = now.getUTCFullYear();
  const opened =
    now.getUTCMonth() > OPENS.month || (now.getUTCMonth() === OPENS.month && now.getUTCDate() >= OPENS.day);
  return opened ? y : y - 1;
}

/** Newest first. */
export function recapYears(now: Date = new Date()): number[] {
  const years: number[] = [];
  for (let y = latestRecapYear(now); y >= FIRST_RECAP_YEAR; y--) years.push(y);
  return years;
}

export function isRecapYear(year: number, now: Date = new Date()): boolean {
  return Number.isInteger(year) && year >= FIRST_RECAP_YEAR && year <= latestRecapYear(now);
}

/** The banner shows from the opening until mid January. */
export function isRecapSeason(now: Date = new Date()): boolean {
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  return (m === OPENS.month && d >= OPENS.day) || (m === BANNER_UNTIL.month && d <= BANNER_UNTIL.day);
}

/**
 * The recap years since an account or community was created (its creation year included):
 * a year before it existed can only answer "no recap". An unknown or unreadable date keeps
 * every year.
 */
export function recapYearsSince(created: string | undefined, now: Date = new Date()): number[] {
  // the written year: Hive dates carry no time zone, so parsing one would read it in the server's
  const match = created ? /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/.exec(created) : null;
  if (!match) return recapYears(now);
  const since = Number(match[1]);
  const years = recapYears(now).filter((y) => y >= since);
  // created after the latest recap year (early January): that year still answers, with its notice
  return years.length ? years : [latestRecapYear(now)];
}
