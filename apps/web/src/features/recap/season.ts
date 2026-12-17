/**
 * Which recap years exist and when the season is on. A year's recap opens in
 * its last days (the year so far) and is the latest until the next one opens.
 * 2025 is the first year recaps were built for.
 */
export const FIRST_RECAP_YEAR = 2025;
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
