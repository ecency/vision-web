"use client";

import { getDiscoverLeaderboardQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import i18next from "i18next";
import { FollowControls, ProfileLink, UserAvatar } from "@/features/shared";
import { useMemo } from "react";
import { StyledTooltip } from "@ui/tooltip";
import { Button } from "@ui/button";
import { UilInfoCircle } from "@tooni/iconscout-unicons-react";
import { LeaderBoardItem } from "@/entities";

export function WaveFollowsCard() {
  const { data } = useQuery(getDiscoverLeaderboardQueryOptions("day"));
  const { activeUser } = useActiveAccount();

  const items = useMemo(() => {
    if (!data) {
      return [];
    }

    const others = data.filter(({ _id }) => _id !== activeUser?.username);
    const result: LeaderBoardItem[] = [];

    // Use CSPRNG for the pick — the username flows into URLs and is treated
    // as taint by CodeQL when sourced from Math.random; equivalent UX,
    // satisfies js/insecure-randomness.
    const pickIndex = (n: number) => {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % n;
    };

    while (result.length < 5 && others.length > 0) {
      result.push(...others.splice(pickIndex(others.length), 1));
    }

    return result;
  }, [data, activeUser]);

  return (
    <div className="rounded-2xl reading-surface p-4">
      <div className="font-semibold mb-6 flex justify-between items-center gap-4">
        <span>{i18next.t("waves.who-to-follow")}</span>
        <StyledTooltip content={i18next.t("waves.who-to-follow-hint")}>
          <Button icon={<UilInfoCircle />} size="xs" appearance="gray-link" aria-label={i18next.t("waves.who-to-follow-hint")} />
        </StyledTooltip>
      </div>
      <div className="flex flex-col gap-4">
        {items?.map((item, i) => (
          <div className="flex justify-between items-center gap-4 font-semibold" key={i}>
            <ProfileLink
              username={item._id}
              className="flex items-center gap-4 text-dark-default dark:text-white text-sm"
            >
              <UserAvatar size="medium" username={item._id} />
              <div>@{item._id}</div>
            </ProfileLink>
            <div className="flex gap-2">
              <FollowControls targetUsername={item._id} where="chat-box" showMute={false} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
