"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import {
  hsTokenRenew,
  useAccountUpdate,
  useSetCommunityRole,
  useUpdateCommunity
} from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk";
import { useGlobalStore } from "@/core/global-store";
import { User } from "@/entities";
import { delay } from "@/utils";
import { isValidAccountName } from "@/utils/hive-account-name";
import * as ls from "@/utils/local-storage";
import { EcencyAnalytics } from "@ecency/sdk";
import i18next from "i18next";
import Cookies from "js-cookie";
import Head from "next/head";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  CommunityCreateDoneStep,
  CommunityCreateSetupStep,
  CommunityCreateStepper,
  CommunityStepperSteps
} from "../create/_components";

/**
 * Tracks the multi-step community creation flow after HiveSigner callback. The
 * account is created and paid for before this page opens.
 *
 * Steps:
 * 1. "token"       - fetching HiveSigner token, creating community user
 * 2. "set-role"    - setting the admin role (community user added to store)
 * 3. "update-props"- updating community properties
 * 4. "set-share"   - storing the default beneficiary, when one was typed
 * 5. "done"        - all operations complete
 */
type CreationPhase = "token" | "set-role" | "update-props" | "set-share" | "done";

// The account ClientInit restores after a full page load, which the return from
// HiveSigner always is.
function hasSavedAccount() {
  const saved = ls.get("active_user") ?? Cookies.get("active_user");
  return !!saved && !!ls.get(`user_${saved}`);
}

export function CommunityCreateHsPage() {
  const router = useRouter();
  const params = useSearchParams();

  const { activeUser } = useActiveAccount();
  const addUser = useGlobalStore((s) => s.addUser);

  const { mutateAsync: recordActivity } = EcencyAnalytics.useRecordActivity(
    activeUser?.username,
    "community-created" as any
  );

  const [username, setUsername] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [step, setStep] = useState(CommunityStepperSteps.CREATING);
  const [progress, setProgress] = useState("");
  const [phase, setPhase] = useState<CreationPhase>("token");
  const [isFailed, setIsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // The account that paid for the community: its admin, whoever is active later
  const creatorRef = useRef("");
  // The phase and attempt that already ran, to prevent double-execution
  const startedRef = useRef("");

  // Singleton web broadcast adapter for SDK mutations
  const adapter = getWebBroadcastAdapter();

  // SDK mutation hooks – we use the SDK hooks directly (not the web wrappers from
  // @/api/sdk-mutations) because this flow broadcasts AS the community account, not
  // as activeUser. The web wrappers hardcode activeUser?.username as the broadcaster.
  // Username updates via state after HiveSigner token acquisition, causing re-render
  // so hooks capture the correct community username before mutations fire.
  const { mutateAsync: setRole } = useSetCommunityRole(username, username, { adapter });
  const { mutateAsync: updateCommunity } = useUpdateCommunity(username, username, { adapter });
  const { mutateAsync: updateAccount } = useAccountUpdate(username, { accessToken });

  const activeUsername = activeUser?.username;
  const code = params?.get("code");
  const title = params?.get("title")?.trim() ?? "";
  const about = params?.get("about")?.trim() ?? "";
  // Another account may have become active since the payment
  const creator = params?.get("creator");
  const shareAccount = params?.get("beneficiary") ?? "";
  const shareWeight = Number(params?.get("weight"));

  useEffect(() => {
    const run = `${phase} ${attempt}`;
    if (phase === "done" || startedRef.current === run) return;

    if (!creatorRef.current) {
      if (!code || (!activeUsername && !hasSavedAccount())) {
        startedRef.current = run;
        router.push("/");
        return;
      }
      // The saved account is not restored yet
      if (!activeUsername) return;
      creatorRef.current = creator || activeUsername;
    }
    startedRef.current = run;

    const phases = {
      token: async () => {
        setProgress(i18next.t("communities-create.progress-user"));
        const response = await hsTokenRenew(code!);
        // Add community user to store so the web broadcast adapter can find its credentials
        addUser({
          username: response.username,
          accessToken: response.access_token,
          refreshToken: response.refresh_token,
          expiresIn: response.expires_in,
          postingKey: null,
          loginType: "hivesigner"
        } satisfies User);
        // The next phase runs after a re-render, with the hooks above on this name
        setUsername(response.username);
        setAccessToken(response.access_token);
        setPhase("set-role");
      },
      "set-role": async () => {
        setProgress(i18next.t("communities-create.progress-role", { u: creatorRef.current }));
        await setRole({ account: creatorRef.current, role: "admin" });
        setPhase("update-props");
      },
      "update-props": async () => {
        setProgress(i18next.t("communities-create.progress-props"));
        await updateCommunity({
          title,
          about,
          lang: "en",
          description: "",
          flag_text: "",
          is_nsfw: false
        });
        setPhase("set-share");
      },
      "set-share": async () => {
        if (isValidAccountName(shareAccount) && shareWeight >= 1 && shareWeight <= 10000) {
          await updateAccount({
            profile: { beneficiary: { account: shareAccount, weight: Math.round(shareWeight) } }
          });
        }
        // Wait for hivemind to synchronize community data
        await delay(3000);
        setStep(CommunityStepperSteps.DONE);
        setPhase("done");
        recordActivity().catch(() => {});
      }
    };

    phases[phase]().catch((e) => {
      console.error("[Community][Create][HS] Setup step failed", e);
      setIsFailed(true);
    });
  }, [
    about,
    activeUsername,
    addUser,
    attempt,
    code,
    creator,
    phase,
    recordActivity,
    router,
    setRole,
    shareAccount,
    shareWeight,
    title,
    updateAccount,
    updateCommunity
  ]);

  // Runs the failed phase again, and only that one
  const retry = () => {
    setIsFailed(false);
    setAttempt((n) => n + 1);
  };

  return (
    <>
      <Head>
        <title>{i18next.t("communities-create.page-title")}</title>
        <meta name="description" content={i18next.t("communities-create.description")} />
      </Head>

      <div className="container mx-auto grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-8 lg:gap-10 xl:gap-12 items-start">
        <CommunityCreateStepper step={step} />
        {step === CommunityStepperSteps.CREATING && (
          <CommunityCreateSetupStep progress={progress} isFailed={isFailed} onRetry={retry} />
        )}

        {step === CommunityStepperSteps.DONE && <CommunityCreateDoneStep username={username} />}
      </div>
    </>
  );
}
