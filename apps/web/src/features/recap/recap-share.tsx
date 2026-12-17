"use client";

import type { AccountRecap } from "@ecency/sdk";
import i18next from "i18next";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { Button } from "@ui/button";
import { usePublishHandoffWriter } from "@/app/publish/_hooks/use-publish-handoff";
import defaults from "@/defaults";
import { buildRecapPost } from "./publish-recap";
import { recapCardUrl, recapUrl } from "./urls";
import { RecapHideSwitch } from "./recap-hide-switch";
import { RecapEyebrow } from "./recap-tile";
import { useRecapT } from "./voice";

export function RecapShare({
  recap,
  isOwner,
  hidden
}: {
  recap: AccountRecap;
  isOwner: boolean;
  hidden: boolean;
}) {
  const router = useRouter();
  const t = useRecapT();
  const stage = usePublishHandoffWriter();
  const [copied, setCopied] = useState(false);
  const link = recapUrl(defaults.base, recap.account, recap.year);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const publish = () => {
    const post = buildRecapPost(recap, defaults.base);
    stage(post.body, post.title, post.tags);
    router.push("/publish");
  };

  return (
    <div className="flex flex-col gap-5">
      <RecapEyebrow>{t("recap.share-title", { year: recap.year })}</RecapEyebrow>
      {!hidden && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={recapCardUrl(recap.account, recap.year, "feed")}
            alt={i18next.t("recap.card-alt", { name: recap.account, year: recap.year })}
            className="w-full rounded-xl"
          />
          <p className="m-0 self-center text-sm text-[#c4d5ef]">{i18next.t("recap.card-hint")}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {isOwner && (
          <Button onClick={publish} className="!bg-[#2d6dcc] !text-white">
            {i18next.t("recap.publish-post")}
          </Button>
        )}
        <Button appearance="gray" onClick={copy}>
          {copied ? i18next.t("recap.link-copied") : i18next.t("recap.copy-link")}
        </Button>
        {!hidden && (
          <>
            <Button appearance="gray" href={recapCardUrl(recap.account, recap.year, "feed")} download={`recap-${recap.year}.png`}>
              {i18next.t("recap.download-feed")}
            </Button>
            <Button appearance="gray" href={recapCardUrl(recap.account, recap.year, "story")} download={`recap-${recap.year}-story.png`}>
              {i18next.t("recap.download-story")}
            </Button>
          </>
        )}
      </div>
      {isOwner && (
        <div className="rounded-2xl bg-[#ffffff] p-4 text-[#1a2233]">
          <RecapHideSwitch username={recap.account} year={recap.year} hidden={hidden} />
          <p className="m-0 mt-2 text-sm text-[#4a5568]">{i18next.t("recap.show-on-profile-hint")}</p>
        </div>
      )}
      {isOwner && <p className="m-0 text-sm text-[#c4d5ef]">{i18next.t("recap.publish-hint")}</p>}
    </div>
  );
}
