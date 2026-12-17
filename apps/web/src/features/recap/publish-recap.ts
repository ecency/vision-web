import type { AccountRecap } from "@ecency/sdk";
import i18next from "i18next";
import { bookPages, formatCount, monthName } from "./format";
import { recapCardUrl, recapUrl } from "./urls";

/**
 * A post the owner can publish about their year. It is staged for the
 * composer, where they review and edit it before anything is broadcast. It
 * carries public figures only: rewards and Points stay off it, as they stay
 * off the public recap.
 */
/** Brackets would end the markdown link text early. */
const escapeLinkText = (text: string) => text.replace(/[[\]\\]/g, (c) => `\\${c}`);

export function buildRecapPost(recap: AccountRecap, base: string) {
  const year = recap.year;
  const lines: string[] = [];
  const add = (key: string, value: number, extra: Record<string, unknown> = {}) => {
    if (value > 0) lines.push(`- ${i18next.t(key, { n: formatCount(value), ...extra })}`);
  };

  add("recap.post-words", recap.words, { pages: formatCount(bookPages(recap.words)) });
  add("recap.post-posts", recap.posts);
  add("recap.post-comments", recap.comments);
  add("recap.post-waves", recap.waves);
  add("recap.post-active-days", recap.activeDays);
  add("recap.post-streak", recap.longestStreak > 1 ? recap.longestStreak : 0);
  add("recap.post-followers", recap.newFollowers);

  const body = [
    // the share card on top: the post's picture and its thumbnail on every Hive frontend
    `![${i18next.t("recap.card-alt", { name: recap.account, year })}](${base}${recapCardUrl(recap.account, year, "feed")})`,
    "",
    i18next.t("recap.post-intro", { year }),
    "",
    lines.join("\n"),
    "",
    `**${i18next.t("recap.post-persona")}: ${i18next.t(`recap.persona-${recap.persona}`)}**`,
    i18next.t(`recap.persona-${recap.persona}-text`),
    ...(recap.busiestMonth ? ["", i18next.t("recap.post-busiest", { month: monthName(recap.busiestMonth) })] : []),
    ...(recap.topPosts[0]
      ? [
          "",
          `${i18next.t("recap.post-top")}: [${escapeLinkText(recap.topPosts[0].title)}](${base}/@${recap.account}/${recap.topPosts[0].permlink})`
        ]
      : []),
    ...(recap.supporters.length
      ? ["", `${i18next.t("recap.post-thanks")} ${recap.supporters.map((p) => `@${p.account}`).join(", ")}`]
      : []),
    "",
    `${i18next.t("recap.post-see-yours")} ${recapUrl(base, recap.account, year)}`
  ].join("\n");

  return {
    title: i18next.t("recap.post-title", { year }),
    body,
    tags: ["recap", `recap${year}`, "hive", "ecency"]
  };
}
