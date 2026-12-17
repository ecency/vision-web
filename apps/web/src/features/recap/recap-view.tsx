"use client";

import type { AccountRecap, RecapMeta, RecapRewards } from "@ecency/sdk";
import i18next from "i18next";
import React, { ReactNode, useMemo, useState } from "react";
import { Button } from "@ui/button";
import { HowWeCounted } from "./how-we-counted";
import { HIVE_FIRST_YEAR } from "./season";
import {
  IntroScreen,
  LightScreen,
  PeopleScreen,
  PersonaScreen,
  RewardsScreen,
  WritingScreen
} from "./recap-screens";
import { RecapShare } from "./recap-share";
import { RecapStory } from "./recap-story";
import { recapT, RecapVoiceProvider } from "./voice";

interface Chapter {
  id: string;
  title: string;
  node: ReactNode;
}

/**
 * An account's year: chapters down the page on a wide screen, with "Play as a
 * story" to see them one at a time (how a phone opens it, see `startAsStory`).
 *
 * `rewards` is the owner's own; pass null for anyone else. The rewards
 * chapter exists only when it is given, so a visitor's page has no place
 * that could show money.
 */
export function RecapView({
  meta,
  recap,
  rewards,
  isOwner,
  hidden = false,
  startAsStory = false
}: {
  meta: RecapMeta;
  recap: AccountRecap;
  rewards: RecapRewards | null;
  isOwner: boolean;
  hidden?: boolean;
  startAsStory?: boolean;
}) {
  const [story, setStory] = useState(startAsStory);
  const ownRewards = isOwner ? rewards : null;
  const voice = isOwner ? "owner" : "visitor";

  const chapters = useMemo<Chapter[]>(() => {
    const t = (key: string) => recapT(voice, key);
    const share: Chapter = {
      id: "share",
      title: t("recap.chapter-share"),
      node: <RecapShare recap={recap} isOwner={isOwner} hidden={hidden} />
    };
    const money: Chapter[] = ownRewards
      ? [
          {
            id: "rewards",
            title: t("recap.chapter-rewards"),
            node: <RewardsScreen recap={recap} rewards={ownRewards} />
          }
        ]
      : [];
    if (recap.light) {
      return [
        { id: "year", title: t("recap.chapter-year"), node: <LightScreen recap={recap} /> },
        ...money,
        share
      ];
    }
    return [
      { id: "intro", title: t("recap.chapter-intro"), node: <IntroScreen recap={recap} /> },
      { id: "writing", title: t("recap.chapter-writing"), node: <WritingScreen recap={recap} /> },
      { id: "people", title: t("recap.chapter-people"), node: <PeopleScreen recap={recap} /> },
      ...money,
      { id: "persona", title: t("recap.chapter-persona"), node: <PersonaScreen recap={recap} /> },
      share
    ];
    }, [recap, ownRewards, isOwner, hidden, voice]);

  return (
    <RecapVoiceProvider voice={voice}>
    <div className="recap-page rounded-3xl bg-[#081c36] text-white">
      <div className="flex flex-col gap-4 px-6 pb-6 pt-8 md:px-10">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setStory(true)} className="!bg-[#2d6dcc] !text-white">
            {i18next.t("recap.play-story")}
          </Button>
          <HowWeCounted className="text-[#c4d5ef]" />
          {!meta.final && (
            <span className="text-sm text-[#c4d5ef]">{i18next.t("recap.year-so-far")}</span>
          )}
          {recap.year === HIVE_FIRST_YEAR && (
            <span className="text-sm text-[#c4d5ef]">{i18next.t("recap.hive-first-year")}</span>
          )}
        </div>
      </div>
      <div className="grid gap-8 px-6 pb-10 md:grid-cols-[180px_1fr] md:px-10">
        <nav aria-label={i18next.t("recap.chapters")} className="hidden md:block">
          <ol className="sticky top-24 m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {chapters.map((c) => (
              <li key={c.id}>
                <a href={`#recap-${c.id}`} className="text-[#c4d5ef] hover:text-white">
                  {c.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex flex-col gap-6">
          {chapters.map((c) => (
            <section
              key={c.id}
              id={`recap-${c.id}`}
              aria-label={c.title}
              className="scroll-mt-24 rounded-3xl bg-[#2d5aa0] p-6 md:p-10"
            >
              {c.node}
            </section>
          ))}
        </div>
      </div>
      {story && (
        <RecapStory
          label={i18next.t("recap.story-label", { name: recap.account, year: recap.year })}
          screens={chapters.map((c) => (
            <div key={c.id}>{c.node}</div>
          ))}
          onClose={() => setStory(false)}
        />
      )}
    </div>
    </RecapVoiceProvider>
  );
}
