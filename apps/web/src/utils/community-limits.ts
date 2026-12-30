import i18next from "i18next";

/**
 * What hivemind takes of a community's settings (_read_props in its hive/indexer/community.py).
 * When one value does not fit it drops all of them, though the transaction itself went through.
 * Blanks at the ends are refused as well: they go when the values are sent.
 */
const TITLE_MIN = 3;
const TITLE_MAX = 20;
const ABOUT_MAX = 120;
const TEXT_MAX = 1000;

/** In characters, as hivemind counts: an emoji is one, not two. */
const lengthOf = (text: string) => [...text].length;

const tooLong = (value: string, n: number) =>
  lengthOf(value.trim()) > n ? i18next.t("validation.max-length", { n }) : undefined;

/** What is wrong with it, for the reader. Undefined when nothing is. */
export function communityTitleProblem(value: string): string | undefined {
  const title = value.trim();
  if (!title) return i18next.t("validation.required");
  if (/^[@#]/.test(title)) return i18next.t("communities-create.title-prefix");
  if (lengthOf(title) < TITLE_MIN) return i18next.t("validation.min-length", { n: TITLE_MIN });
  return tooLong(title, TITLE_MAX);
}

export const communityAboutProblem = (value: string) => tooLong(value, ABOUT_MAX);

/** The description, and the rules. */
export const communityTextProblem = (value: string) => tooLong(value, TEXT_MAX);
