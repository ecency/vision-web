import React, { useCallback, useEffect, useState } from "react";
import useDebounce from "react-use/lib/useDebounce";
import { UsernameDataItem } from "./common";
import { FormControl, InputGroup } from "@ui/input";
import { Spinner } from "@ui/spinner";
import { Button } from "@ui/button";
import { getCommunitiesQueryOptions, lookupAccountsQueryOptions } from "@ecency/sdk";
import { error, UserAvatar } from "@/features/shared";
import { formatError } from "@/api/format-error";
import { closeSvg } from "@ui/svg";
import { useQueryClient } from "@tanstack/react-query";
import i18next from "i18next";

interface Props {
  isCommunity?: boolean;
  recentList: UsernameDataItem[] | undefined;
  setRecentList: (l: UsernameDataItem[]) => void;
  username: string;
  setUsername: (v: string) => void;
  setItem?: (i: UsernameDataItem) => void;
}

export const DeckAddColumnSearchBox = ({
  username,
  setUsername,
  recentList,
  isCommunity,
  setItem,
  setRecentList
}: Props) => {
  const queryClient = useQueryClient();
  const [prefilledUsername, setPrefilledUsername] = useState(username || "");
  // The box keeps what was typed; the value is normalised here, not written back, so the box
  // never differs from what an input method or extension holds (they looped rewriting it).
  const [typedUsernameInput, setTypedUsernameInput] = useState(username || "");
  const usernameInput = typedUsernameInput.toLowerCase();
  const [usernameData, setUsernameData] = useState<UsernameDataItem[]>([]);
  const [isUsernameDataLoading, setIsUsernameDataLoading] = useState(false);
  const [triggerFetch, setTriggerFetch] = useState(false);
  const [isRecent, setIsRecent] = useState(true);

  useDebounce(
    async () => {
      if (!triggerFetch) {
        return;
      }

      if (usernameInput === "") {
        setIsUsernameDataLoading(false);
        return;
      }

      setIsUsernameDataLoading(true);

      try {
        let data: UsernameDataItem[];

        if (isCommunity) {
          const communitiesResponse = await queryClient.fetchQuery(
            getCommunitiesQueryOptions("rank", usernameInput, 4)
          );
          data =
            communitiesResponse?.map(({ title, about, name }) => ({
              name: title,
              description: about,
              tag: name
            })) ?? [];
        } else {
          const usersResponse = await queryClient.fetchQuery(
            lookupAccountsQueryOptions(usernameInput, 5)
          );
          data = usersResponse.map((u) => ({ name: u }));
        }

        if (data) {
          setUsernameData(data);
          setIsRecent(false);
        }
      } catch (e) {
        error(...formatError(e));
      } finally {
        setIsUsernameDataLoading(false);
        setTriggerFetch(false);
      }
    },
    500,
    [usernameInput]
  );

  const resetToRecentList = useCallback(() => {
    setUsername("");
    setIsRecent(true);
    if (recentList) {
      setUsernameData(recentList);
    }
  }, [setUsername, recentList]);

  useEffect(() => {
    if (!usernameInput) {
      resetToRecentList();
    }
    if (usernameInput !== prefilledUsername) {
      setTriggerFetch(true);
      setPrefilledUsername("");
    }
  }, [usernameInput, prefilledUsername, resetToRecentList]);

  return (
    <div className="deck-add-column-search-box">
      <InputGroup prepend={isUsernameDataLoading ? <Spinner /> : "@"}>
        <FormControl
          type="text"
          autoFocus={true}
          placeholder=""
          className="lowercase placeholder:normal-case"
          autoCapitalize="none"
          autoCorrect="off"
          value={typedUsernameInput}
          onChange={(e) => {
            setTypedUsernameInput(e.target.value);
          }}
        />
      </InputGroup>
      <div className="users-list">
        {isRecent && !!recentList?.length && (
          <div className="recent-label">{i18next.t("decks.columns.recent")}</div>
        )}
        {usernameData.map((i) => (
          <div
            className="users-list-item"
            key={i.name}
            role="button"
            tabIndex={0}
            onClick={() => {
              setUsername(i.name);
              setRecentList([
                ...(recentList ?? []),
                ...(recentList?.some((it) => it.name === i.name) ? [] : [i])
              ]);

              if (setItem) {
                setItem(i);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setUsername(i.name);
                setRecentList([
                  ...(recentList ?? []),
                  ...(recentList?.some((it) => it.name === i.name) ? [] : [i])
                ]);

                if (setItem) {
                  setItem(i);
                }
              }
            }}
          >
            <UserAvatar size="medium" username={i.tag || i.name} />
            <div className="flex w-full flex-col">
              <div className="username">{i.name}</div>
              <div className="description">{i.description}</div>
            </div>
            {isRecent && !!recentList?.length && (
              <Button
                appearance="link"
                onClick={(e: { stopPropagation: () => void }) => {
                  e.stopPropagation();
                  const nextData = recentList?.filter((it) => it.name !== i.name) ?? [];
                  setRecentList(nextData);
                  setUsernameData(nextData);
                }}
              >
                {closeSvg}
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
