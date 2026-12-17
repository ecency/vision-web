import i18next from "i18next";

const locale = () => i18next.language || "en-US";

/** A figure as the reader's locale writes it (61,400). */
export function formatCount(value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale(), { maximumFractionDigits }).format(value);
}

/** 1 to 12 -> the month's name in the reader's language. */
export function monthName(month: number): string {
  return new Intl.DateTimeFormat(locale(), { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, month - 1, 1))
  );
}

/** 0 (Monday) to 6 (Sunday) -> the weekday's name. 2024-01-01 was a Monday. */
export function weekdayName(weekday: number): string {
  return new Intl.DateTimeFormat(locale(), { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, 1 + weekday))
  );
}

/** A printed book page holds about 250 words. */
export const WORDS_PER_PAGE = 250;

export function bookPages(words: number): number {
  return Math.round(words / WORDS_PER_PAGE);
}

/** "@name" without the "@" for links and avatars. */
export const bare = (name: string) => name.replace(/^@/, "");
