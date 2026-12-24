"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import i18next from "i18next";
import { useGlobalStore } from "@/core/global-store";
import { useHsLoginRefresh, useRecordUserActivity } from "@/api/mutations";
import { sentry } from "@/core/sentry/lazy-sentry";
import { UserAvatar } from "@/features/shared/user-avatar";
import { decodeToken, validateToken } from "@/utils";
import { buildAuthTransferUri, canOpenApp, openInApp } from "@/utils/auth-transfer";
import defaults from "@/defaults";
import { Alert } from "@ui/alert";
import { Button } from "@ui/button";

interface Props {
  code: string;
  username: string;
}

/**
 * The login link of the "account created" e-mail. Anybody can make somebody open a link, so it only
 * asks: nothing is sent before a button is pressed, and the code, the link and the answer have to be
 * about the same account.
 */
export function AuthEmailLogin({ code, username }: Props) {
  const router = useRouter();

  const addUser = useGlobalStore((s) => s.addUser);
  const setActiveUser = useGlobalStore((s) => s.setActiveUser);
  const toggleUiProp = useGlobalStore((s) => s.toggleUiProp);

  const { mutateAsync: recordActivity } = useRecordUserActivity();
  const { mutateAsync: hsTokenRenew } = useHsLoginRefresh();

  const [pending, setPending] = useState<"here" | "app" | null>(null);
  const [failed, setFailed] = useState(false);
  const [offerApp, setOfferApp] = useState(false);
  const busy = useRef(false);

  useEffect(() => setOfferApp(canOpenApp()), []);

  const problem =
    decodeToken(code)?.authors?.[0] !== username
      ? "email-invalid"
      : !validateToken(code)
        ? "email-expired"
        : null;

  const logIn = useCallback(
    async (where: "here" | "app") => {
      if (busy.current) {
        return;
      }
      busy.current = true;
      setPending(where);
      setFailed(false);
      try {
        const response = await hsTokenRenew({ code });
        if (response.username !== username) {
          throw new Error("The login answer is for another account");
        }

        if (where === "app") {
          openInApp(
            buildAuthTransferUri(
              username,
              response.access_token,
              response.refresh_token,
              response.expires_in
            )
          );
          return;
        }

        addUser({
          username,
          accessToken: response.access_token,
          refreshToken: response.refresh_token,
          expiresIn: response.expires_in,
          tokenObtainedAt: Date.now(),
          postingKey: null,
          loginType: "hivesigner"
        });
        setActiveUser(username);

        // A one-time points reward: a failed request must not undo a login that has happened.
        recordActivity({ ty: 20, username }).catch(() => {});

        router.push(`/@${username}/feed`);
      } catch (e) {
        sentry.captureException(e);
        setFailed(true);
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [addUser, code, hsTokenRenew, recordActivity, router, setActiveUser, username]
  );

  return (
    <div className="flex gap-4 md:gap-8 items-center flex-col p-4 sm:p-6 md:p-8 lg:p-12 w-full">
      <Image src={defaults.logo} alt="logo" width={96} height={96} />
      <h1 className="text-xl md:text-3xl font-semibold text-blue-dark-sky text-center">
        {i18next.t("hs-login.email-title")}
      </h1>
      {problem ? (
        <>
          <Alert appearance="warning">{i18next.t(`hs-login.${problem}`)}</Alert>
          <Button
            size="lg"
            onClick={() => {
              // The login dialog is part of the navbar, which this page does not have.
              router.push("/");
              toggleUiProp("login", true);
            }}
          >
            {i18next.t("g.login")}
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col items-center gap-2">
            <UserAvatar username={username} size="large" />
            <div className="font-semibold break-all">@{username}</div>
          </div>
          <p className="text-center">{i18next.t("hs-login.email-message")}</p>
          {failed && (
            <div role="alert">
              <Alert appearance="danger">{i18next.t("hs-login.email-failed")}</Alert>
            </div>
          )}
          <div className="flex flex-col gap-3 w-full max-w-sm">
            <Button
              size="lg"
              full={true}
              disabled={!!pending}
              isLoading={pending === "here"}
              onClick={() => logIn("here")}
            >
              {i18next.t("hs-login.email-login", { username })}
            </Button>
            {offerApp && (
              <Button
                size="lg"
                full={true}
                outline={true}
                disabled={!!pending}
                isLoading={pending === "app"}
                onClick={() => logIn("app")}
              >
                {i18next.t("hs-login.email-open-app")}
              </Button>
            )}
            <Button
              size="lg"
              full={true}
              appearance="gray-link"
              disabled={!!pending}
              onClick={() => router.push("/")}
            >
              {i18next.t("g.cancel")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
