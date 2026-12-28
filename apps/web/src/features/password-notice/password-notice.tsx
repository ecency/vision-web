"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { QueryIdentifiers } from "@/core/react-query";
import { getLoginType } from "@/utils/user-token";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@ui/button";
import i18next from "i18next";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { PropsWithChildren, useState } from "react";
import { hasFirstPassword, keepQuiet, mayHaveFirstPassword } from "./first-password";

const ManageKeysDialog = dynamic(
  () =>
    import(
      "@/app/(dynamicPages)/profile/[username]/permissions/_components/manage-keys-dialog"
    ).then((m) => m.ManageKeysDialog),
  { ssr: false }
);

/** Pages where a card over the content is in the way of something being done. */
const BUSY_PAGES =
  /^\/(publish|submit|draft|decks|chats|auth|signup|onboard|recover-account)|\/edit(-classic)?$/;

/**
 * Offers a new password to somebody who still has the one their account was
 * created with. Takes the place of the announcements (`children`): both are cards
 * in the same corner.
 */
export function PasswordNotice({ children }: PropsWithChildren) {
  const pathname = usePathname();
  const { username, account } = useActiveAccount();
  // The accounts the card was closed for, and the one the dialog is open for.
  const [closedFor, setClosedFor] = useState<string[]>([]);
  const [openFor, setOpenFor] = useState<string | null>(null);

  const isOffered =
    !!username &&
    !closedFor.includes(username) &&
    !BUSY_PAGES.test(pathname ?? "") &&
    getLoginType(username) !== "metamask" &&
    mayHaveFirstPassword(account);

  const { data: isFirst, isFetching } = useQuery({
    queryKey: [QueryIdentifiers.FIRST_PASSWORD, username],
    queryFn: async () => {
      const first = await hasFirstPassword(username!);
      if (!first) keepQuiet(username!);
      return first;
    },
    enabled: isOffered,
    staleTime: Infinity,
    retry: false
  });

  // Before anything else: the answer changes as soon as the new password works.
  if (username && openFor === username) {
    return (
      <ManageKeysDialog
        show={true}
        initialMode="password"
        onHide={() => {
          setOpenFor(null);
          setClosedFor((names) => [...names, username]);
        }}
      />
    );
  }
  if (username && closedFor.includes(username)) return null;
  if (isFetching) return null;
  if (!isOffered || !isFirst) return children;

  return (
    <div className="announcement-container">
      <section className="feedback-announcement" aria-labelledby="password-notice-title">
        <h2 id="password-notice-title" className="announcement-title">
          {i18next.t("password-notice.title")}
        </h2>
        <div className="announcement-message my-3">
          <p>{i18next.t("password-notice.text")}</p>
        </div>
        <div className="flex flex-wrap actions">
          <Button onClick={() => setOpenFor(username)}>
            {i18next.t("password-notice.create")}
          </Button>
          <Button
            outline={true}
            onClick={() => {
              keepQuiet(username);
              setClosedFor((names) => [...names, username]);
            }}
          >
            {i18next.t("password-notice.later")}
          </Button>
        </div>
      </section>
    </div>
  );
}
