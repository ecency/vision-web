"use client";

import { getCommunityRecapQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import Link from "next/link";
import React, { useState } from "react";
import { Button } from "@ui/button";
import { Spinner } from "@ui/spinner";
import { formatCount, monthName } from "./format";
import { HowWeCounted } from "./how-we-counted";
import { RecapUnavailable } from "./recap-unavailable";
import { HIVE_FIRST_YEAR } from "./season";

/** A community's year: totals, top posts, most active authors and repliers. */
/** `years` comes from the server page, so the chips hydrate as they rendered. */
export function CommunityRecap({ community, years }: { community: string; years: number[] }) {
  const [year, setYear] = useState(years[0]);
  const { data, isError, refetch } = useQuery(getCommunityRecapQueryOptions(year, community));

  let body: React.ReactNode;
  if (data?.status === "ok") {
    const r = data.recap;
    const figures = [
      { key: "posts", value: r.posts },
      { key: "comments", value: r.comments },
      { key: "authors", value: r.activeAuthors },
      { key: "first-time", value: r.firstTimeAuthors },
      { key: "commenters", value: r.commenters }
    ].filter((f) => f.value > 0);
    body = (
      <div className="flex flex-col gap-6 rounded-3xl bg-[#2d5aa0] p-6 text-white md:p-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="m-0 text-3xl font-black">{i18next.t("recap.community-title", { year })}</h2>
          <HowWeCounted className="text-[#c4d5ef]" kind="community" />
        </div>
        {r.year === HIVE_FIRST_YEAR && (
          <p className="m-0 text-sm text-[#c4d5ef]">{i18next.t("recap.hive-first-year")}</p>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {figures.map((f) => (
            <div key={f.key} className="flex flex-col rounded-2xl bg-[#081c36] p-4">
              <span className="text-2xl font-black">{formatCount(f.value)}</span>
              <span className="text-sm text-[#c4d5ef]">{i18next.t(`recap.community-${f.key}`)}</span>
            </div>
          ))}
        </div>
        {r.busiestMonth && (
          <p className="m-0 text-[#e3ecfa]">{i18next.t("recap.community-busiest", { month: monthName(r.busiestMonth) })}</p>
        )}
        {r.topPosts.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="m-0 text-sm font-bold uppercase tracking-wider text-[#d5e2f7]">
              {i18next.t("recap.community-top-posts")}
            </h3>
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {r.topPosts.map((p) => (
                <li key={`${p.author}/${p.permlink}`}>
                  <Link
                    href={`/${community}/@${p.author}/${p.permlink}`}
                    className="flex items-center gap-3 rounded-2xl bg-[#ffffff] p-3 text-[#1a2233] hover:text-[#1a2233] focus:text-[#1a2233] hover:no-underline"
                  >
                    {p.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image} alt="" className="h-14 w-14 flex-none rounded-xl object-cover" />
                    )}
                    <span className="flex min-w-0 flex-col">
                      <span className="font-bold">{p.title}</span>
                      <span className="text-[13px] text-[#4a5568]">
                        @{p.author} ·{" "}
                        {i18next.t("recap.votes-comments", {
                          votes: formatCount(p.votes),
                          comments: formatCount(p.comments)
                        })}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { key: "top-authors", rows: r.topAuthors.map((a) => ({ account: a.account, n: a.posts, unit: "posts" })) },
            { key: "most-replies", rows: r.mostReplies.map((a) => ({ account: a.account, n: a.comments, unit: "comments" })) }
          ]
            .filter((list) => list.rows.length > 0)
            .map((list) => (
              <section key={list.key} className="flex flex-col gap-2">
                <h3 className="m-0 text-sm font-bold uppercase tracking-wider text-[#d5e2f7]">
                  {i18next.t(`recap.community-${list.key}`)}
                </h3>
                <ol className="m-0 flex list-none flex-col gap-1 p-0">
                  {list.rows.map((row) => (
                    <li key={row.account} className="flex justify-between rounded-xl bg-[#081c36] px-3 py-2">
                      <Link href={`/@${row.account}`} className="font-semibold text-white hover:text-white focus:text-white">
                        @{row.account}
                      </Link>
                      <span className="text-[#c4d5ef]">
                        {formatCount(row.n)} {i18next.t(`recap.community-${row.unit}`)}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
        </div>
      </div>
    );
  } else if (data?.status === "unavailable") {
    body = <RecapUnavailable reason={data.reason} name={community} year={year} posts={data.posts} kind="community" />;
  } else if (isError) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-gray-100 p-6 dark:bg-dark-default">
        <h3 className="m-0 text-xl font-bold">{i18next.t("recap.error-title")}</h3>
        <Button onClick={() => refetch()}>{i18next.t("recap.retry")}</Button>
      </div>
    );
  } else {
    body = (
      <div className="flex items-center gap-3 p-6">
        <Spinner className="h-5 w-5" />
        {i18next.t("recap.loading")}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={i18next.t("recap.years")}>
        {years.map((y) => (
          <button
            key={y}
            type="button"
            aria-pressed={y === year}
            onClick={() => setYear(y)}
            className={`rounded-full border-0 px-4 py-1.5 text-sm font-semibold ${
              y === year ? "bg-[#2d6dcc] text-white" : "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200"
            }`}
          >
            {y}
          </button>
        ))}
      </div>
      {body}
    </div>
  );
}
