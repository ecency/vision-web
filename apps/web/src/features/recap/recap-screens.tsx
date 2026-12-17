"use client";

import type { AccountRecap, RecapRewards } from "@ecency/sdk";
import Link from "next/link";
import React from "react";
import { UserAvatar } from "@/features/shared/user-avatar";
import { CommunityName } from "./community-name";
import { bookPages, formatCount, monthName, weekdayName } from "./format";
import { RecapEyebrow, RecapFigure, RecapHero, RecapPanel } from "./recap-tile";
import { useRecapT, useRecapVoice } from "./voice";

/**
 * The chapters of an account's recap. The desktop page stacks them and the
 * story plays them one by one, so each screen is self-contained and draws
 * only from the figures it is given. Only {@link RewardsScreen} takes money,
 * and callers pass it the owner's rewards alone.
 */

interface ScreenProps {
  recap: AccountRecap;
}

export function IntroScreen({ recap }: ScreenProps) {
  const t = useRecapT();
  const since = recap.memberSince ? new Date(recap.memberSince).getUTCFullYear() : null;
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.eyebrow", { year: recap.year })}</RecapEyebrow>
      <h2 className="m-0 text-4xl font-black leading-tight text-white md:text-5xl">
        {t("recap.intro-title", { year: recap.year, name: recap.account })}
      </h2>
      <p className="m-0 text-lg leading-relaxed text-[#e3ecfa]">{t("recap.intro-text")}</p>
      <div className="flex flex-wrap gap-2">
        {since && (
          <span className="rounded-full bg-[#081c36] px-3 py-1.5 text-sm text-[#c4d5ef]">
            {t("recap.member-since", { year: since })}
          </span>
        )}
        {recap.activeDays > 0 && (
          <span className="rounded-full bg-[#081c36] px-3 py-1.5 text-sm text-[#c4d5ef]">
            {t("recap.active-days", { count: recap.activeDays, n: formatCount(recap.activeDays) })}
          </span>
        )}
      </div>
    </div>
  );
}

export function WritingScreen({ recap }: ScreenProps) {
  const t = useRecapT();
  const pages = bookPages(recap.words);
  const top = recap.topPosts[0];
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.writing-title")}</RecapEyebrow>
      {recap.words > 0 && (
        <RecapHero value={formatCount(recap.words)}>
          {t("recap.words-line")}
          {pages >= 2 && (
            <>
              <br />
              <span className="text-[#ffc46b]">{t("recap.book-line", { pages: formatCount(pages) })}</span>
            </>
          )}
        </RecapHero>
      )}
      <RecapPanel>
        <RecapFigure label={t("recap.posts")} value={recap.posts} />
        <RecapFigure label={t("recap.comments")} value={recap.comments} />
        <RecapFigure label={t("recap.waves")} value={recap.waves} />
        <RecapFigure
          label={t("recap.longest-streak")}
          value={recap.longestStreak > 1 ? recap.longestStreak : 0}
          suffix={` ${t("recap.days")}`}
          accent={true}
        />
      </RecapPanel>
      {top && (
        <div className="flex flex-col gap-2">
          <RecapEyebrow>{t("recap.top-post")}</RecapEyebrow>
          <Link
            href={`/@${recap.account}/${top.permlink}`}
            className="flex items-center gap-3.5 rounded-2xl bg-[#ffffff] p-3 text-[#1a2233] hover:text-[#1a2233] focus:text-[#1a2233] hover:no-underline"
          >
            {top.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={top.image} alt="" className="h-[72px] w-[72px] flex-none rounded-xl object-cover" />
            )}
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-base font-bold leading-snug">{top.title}</span>
              <span className="text-[13px] text-[#4a5568]">
                {top.community && (
                  <>
                    <CommunityName name={top.community} />
                    {" · "}
                  </>
                )}
                {t("recap.votes-comments", {
                  votes: formatCount(top.votes),
                  comments: formatCount(top.comments)
                })}
              </span>
            </span>
          </Link>
        </div>
      )}
      {recap.busiestMonth && (
        <p className="m-0 text-base leading-relaxed text-[#e3ecfa]">
          {t("recap.busiest", {
            month: monthName(recap.busiestMonth),
            weekday: recap.busiestWeekday !== null ? weekdayName(recap.busiestWeekday) : ""
          })}
        </p>
      )}
    </div>
  );
}

export function PeopleScreen({ recap }: ScreenProps) {
  const t = useRecapT();
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.people-title")}</RecapEyebrow>
      <p className="m-0 text-xl font-semibold leading-snug text-white">
        {recap.newFollowers > 0
          ? t("recap.people-line", { followers: formatCount(recap.newFollowers) })
          : t("recap.people-line-no-followers")}
      </p>
      {recap.supporters.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {recap.supporters.map((p) => (
            <li key={p.account}>
              <Link
                href={`/@${p.account}`}
                className="flex items-center gap-3 rounded-2xl bg-[#081c36] px-3 py-2.5 text-white hover:text-white focus:text-white hover:no-underline"
              >
                <UserAvatar username={p.account} size="medium" />
                <span className="flex flex-col">
                  <span className="font-semibold">@{p.account}</span>
                  <span className="text-[13px] text-[#c4d5ef]">
                    {t("recap.votes-replies", {
                      votes: formatCount(p.votes),
                      replies: formatCount(p.replies)
                    })}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {recap.communities.length > 0 && (
        <div className="flex flex-col gap-2">
          <RecapEyebrow>{t("recap.where-you-lived")}</RecapEyebrow>
          <div className="flex flex-wrap gap-2">
            {recap.communities.map((c) => (
              <Link
                key={c.community}
                href={`/trending/${c.community}`}
                className="flex flex-col rounded-2xl bg-[#ffffff] px-4 py-2.5 text-[#1a2233] hover:text-[#1a2233] focus:text-[#1a2233] hover:no-underline"
              >
                <span className="font-bold">
                  <CommunityName name={c.community} />
                </span>
                <span className="text-[13px] text-[#4a5568]">
                  {c.authorRank
                    ? t("recap.author-rank", {
                        rank: c.authorRank,
                        authors: formatCount(c.authors)
                      })
                    : c.commenterTopPercent
                      ? t("recap.top-commenter", { percent: c.commenterTopPercent })
                      : t("recap.posts-comments", {
                          posts: formatCount(c.posts),
                          comments: formatCount(c.comments)
                        })}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Owner only: never rendered without the owner's own rewards. */
export function RewardsScreen({ recap, rewards }: ScreenProps & { rewards: RecapRewards }) {
  const t = useRecapT();
  const authorHp = rewards.authorHp;
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.rewards-title")}</RecapEyebrow>
      {authorHp > 0 && (
        <RecapHero value={`${formatCount(authorHp, 0)} HP`}>
          {rewards.authorHbd > 0 || rewards.authorHive > 0
            ? t("recap.author-rewards-plus", {
                hbd: formatCount(rewards.authorHbd, 0),
                hive: formatCount(rewards.authorHive, 0)
              })
            : t("recap.author-rewards")}
        </RecapHero>
      )}
      <RecapPanel>
        <RecapFigure label={t("recap.curation-rewards")} value={Math.round(rewards.curationHp)} suffix=" HP" />
        <RecapFigure label={t("recap.votes-cast")} value={recap.votesCast} />
        <RecapFigure label={t("recap.points-activity")} value={Math.round(rewards.pointsActivity)} accent={true} />
        <RecapFigure label={t("recap.points-delegation")} value={Math.round(rewards.pointsDelegation)} />
        <RecapFigure label={t("recap.quests-done")} value={recap.questsDone} />
      </RecapPanel>
      <p className="m-0 text-sm text-[#c4d5ef]">{t("recap.rewards-private-note")}</p>
    </div>
  );
}

export function PersonaScreen({ recap }: ScreenProps) {
  const t = useRecapT();
  const growth =
    recap.previousYearPosts && recap.previousYearPosts > 0 && recap.posts > recap.previousYearPosts
      ? Math.round((recap.posts / recap.previousYearPosts) * 10) / 10
      : null;
  const badges: { key: string; value: string; label: string }[] = [];
  for (const measure of ["posts", "comments", "waves", "words"] as const) {
    const percent = recap.topPercent[measure];
    if (percent && percent <= 25) {
      badges.push({
        key: measure,
        value: t("recap.top-percent", { percent }),
        label: t(`recap.top-percent-${measure}`)
      });
    }
  }
  if (growth && growth >= 1.2) {
    badges.push({
      key: "growth",
      value: `${formatCount(growth, 1)}x`,
      label: t("recap.growth", { year: recap.year - 1 })
    });
  }
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.persona-eyebrow", { year: recap.year })}</RecapEyebrow>
      <div className="flex flex-col gap-3">
        <h2 className="m-0 text-5xl font-black leading-none text-[#ffc46b]">
          {t(`recap.persona-${recap.persona}`)}
        </h2>
        <p className="m-0 text-lg leading-relaxed text-[#e3ecfa]">
          {t(`recap.persona-${recap.persona}-text`)}
        </p>
      </div>
      {badges.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {badges.slice(0, 3).map((b) => (
            <div key={b.key} className="flex flex-col gap-1 rounded-2xl bg-[#081c36] p-4">
              <span className="text-2xl font-black text-white">{b.value}</span>
              <span className="text-sm text-[#c4d5ef]">{b.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The short version for a quiet year: what there is, no rankings. */
export function LightScreen({ recap }: ScreenProps) {
  const t = useRecapT();
  const voice = useRecapVoice();
  const top = recap.topPosts[0];
  return (
    <div className="flex flex-col gap-6">
      <RecapEyebrow>{t("recap.eyebrow", { year: recap.year })}</RecapEyebrow>
      <h2 className="m-0 text-4xl font-black leading-tight text-white">{t("recap.light-title")}</h2>
      <RecapPanel>
        <RecapFigure label={t("recap.posts")} value={recap.posts} />
        <RecapFigure label={t("recap.comments")} value={recap.comments} />
        <RecapFigure label={t("recap.waves")} value={recap.waves} />
        <RecapFigure label={t("recap.votes-cast")} value={recap.votesCast} />
        <RecapFigure label={t("recap.new-followers")} value={recap.newFollowers} />
      </RecapPanel>
      {top && (
        <p className="m-0 text-base text-[#e3ecfa]">
          {t("recap.light-highlight")}{" "}
          <Link href={`/@${recap.account}/${top.permlink}`} className="font-bold text-white hover:text-white focus:text-white">
            {top.title}
          </Link>
        </p>
      )}
      {voice === "owner" && (
        <p className="m-0 text-base text-[#e3ecfa]">{t("recap.light-next", { year: recap.year + 1 })}</p>
      )}
    </div>
  );
}
