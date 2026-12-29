import React from "react";
import { UserAvatar } from "@/features/shared";
import { CommunityTypes } from "@/enums";
import i18next from "i18next";
import { Button } from "@/features/ui";
import { Community } from "@/entities";
import { useQuery } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import {
  getCommunityContextQueryOptions,
  getCommunityPermissions,
  getCommunityQueryOptions,
  getCommunityType
} from "@ecency/sdk";

interface Props {
  name: string | null;
  title: string;
  community?: Community;
  onSelect: (value: string | null) => void;
  onHide: () => void;
}

const COMMUNITY_TYPES = {
  [CommunityTypes.Topic]: i18next.t("communities.types.topic"),
  [CommunityTypes.Journal]: i18next.t("communities.types.journal"),
  [CommunityTypes.Council]: i18next.t("communities.types.council")
};

export function CommunitySelectorItem({ name, title, onSelect, onHide, community }: Props) {
  const { activeUser } = useActiveAccount();

  const { data: userContext } = useQuery(
    getCommunityContextQueryOptions(activeUser?.username, name ?? undefined)
  );
  const canPostIn = (type: ReturnType<typeof getCommunityType>) =>
    !!userContext &&
    getCommunityPermissions({
      communityType: type,
      subscribed: userContext.subscribed,
      userRole: userContext.role
    }).canPost;

  // The list of joined communities does not hold their type. Its admins may have opened a
  // community whose name says that only members post, so that one is asked for.
  const { data: loadedCommunity } = useQuery(
    getCommunityQueryOptions(
      name ?? undefined,
      "",
      !community && !!userContext && !canPostIn(getCommunityType(name ?? "", -1))
    )
  );
  const communityType = getCommunityType(
    name ?? "",
    (community ?? loadedCommunity)?.type_id ?? -1
  );
  const canPost = canPostIn(communityType);

  return (
    <Button
      appearance="gray"
      disabled={!canPost && !!name}
      onClick={() => {
        if (canPost || !name) {
          onSelect(name);
          onHide();
        }
      }}
      icon={<UserAvatar username={name ?? activeUser?.username ?? ""} size="small" />}
      iconPlacement="left"
    >
      <div className="text-left flex flex-col">
        <span className="text-xs font-semibold notranslate">{title}</span>
        <span className="text-gray-600 font-semibold text-[9px] uppercase dark:text-gray-400">
          {COMMUNITY_TYPES[communityType]}
        </span>
      </div>
    </Button>
  );
}
