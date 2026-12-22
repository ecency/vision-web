import { useActiveAccount } from "@/core/hooks/use-active-account";
import { UserAvatar } from "@/features/shared/user-avatar";
import { getSearchAccountsByUsernameQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { FormControl, InputGroup } from "@ui/input";
import { Spinner } from "@ui/spinner";
import { useEffect, useRef, useState } from "react";
import { useClickAway, useDebounce } from "react-use";
import { Popover } from "../ui";

interface Props {
  username?: string;
  setUsername: (value: string) => void;
  excludeActiveUser?: boolean;
  recent?: string[];
}

export const SearchByUsername = ({ setUsername, excludeActiveUser, username }: Props) => {
  const { activeUser } = useActiveAccount();

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [usernameInput, setUsernameInput] = useState(username || "");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState(false);

  const { data: usernameData, isLoading: isUsernameDataLoading } = useQuery(
    getSearchAccountsByUsernameQueryOptions(query)
  );

  useDebounce(() => setQuery(usernameInput), 500, [usernameInput]);

  // Until the debounced search catches up, the results belong to the previous
  // input: do not offer them, and show no empty box meanwhile (the field
  // shows its spinner while the search runs).
  const suggestions = query === usernameInput ? (usernameData ?? []) : [];

  // The popover's own click-away cannot see a press made while it is hidden
  // (no names yet), so the list would open later beside a field the user
  // already left. Any press outside the field and the list closes it.
  useClickAway(rootRef, (e) => {
    if (e.target instanceof Node && listRef.current?.contains(e.target)) return;
    setShow(false);
  });

  // The signed-in account is only a starting value: a name the caller gave or
  // the user typed wins, also over the next account.
  const filledRef = useRef<string>(undefined);
  useEffect(() => {
    if (activeUser && !excludeActiveUser && (!username || username === filledRef.current)) {
      filledRef.current = activeUser.username;
      setUsername(activeUser.username);
      setUsernameInput(activeUser.username);
    }
  }, [activeUser?.username, excludeActiveUser]);

  useEffect(() => {
    if (username !== undefined) setUsernameInput(username);
  }, [username]);

  return (
    <Popover
      behavior="click"
      show={show && suggestions.length > 0}
      setShow={setShow}
      directContent={
        <div ref={rootRef}>
          <InputGroup prepend={isUsernameDataLoading ? <Spinner /> : "@"}>
            <FormControl
              type="text"
              placeholder=""
              value={usernameInput}
              onFocus={() => setShow(true)}
              onClick={() => setShow(true)}
              onChange={(e) => {
                setUsername(e.target.value);
                setUsernameInput(e.target.value);
                setShow(true);
              }}
            />
          </InputGroup>
        </div>
      }
    >
      <div
        ref={listRef}
        className="w-full"
        style={{
          width: rootRef.current?.clientWidth
        }}
      >
        {suggestions.map((username) => (
          <div
            key={username}
            className="border-b border-[--border-color] last:border-0 p-2 md:p-4 flex items-center gap-2 md:gap-3 cursor-pointer hover:bg-gray-200 dark:hover-bg-gray-800"
            role="button"
            tabIndex={0}
            onClick={() => {
              setUsername(username);
              setUsernameInput(username);
              setShow(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setUsername(username);
                setUsernameInput(username);
                setShow(false);
              }
            }}
          >
            <UserAvatar size="small" username={username} />
            <div>{username}</div>
          </div>
        ))}
      </div>
    </Popover>
  );
};
