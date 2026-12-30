"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import base58 from "bs58";

import { useHsLoginRefresh } from "@/api/mutations";
import {
  CommunityCreateAccountStep,
  CommunityCreateDetailsStep,
  CommunityCreateDoneStep,
  CommunityCreateSetupStep,
  CommunityCreateSignStep,
  CommunityCreateStepper,
  CommunityStepperSteps
} from "@/app/communities/create/_components";
import { useGlobalStore } from "@/core/global-store";
import { CommunityTypes } from "@/enums";
import { delay, getAccessToken, parseAsset } from "@/utils";
import {
  EcencyAnalytics,
  getChainPropertiesQueryOptions,
  useAccountUpdate,
  useSetCommunityRole,
  useUpdateCommunity
} from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk";
import { sha256 } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import numeral from "numeral";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

function secureRandomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % maxExclusive;
}

function generateUsername(type: CommunityTypes) {
  // The numeric suffix is just a display candidate (the user can edit
  // before creating the account), but the value flows into URLs/avatars
  // so we source it from a CSPRNG to keep CodeQL's taint analysis clean.
  switch (type) {
    case CommunityTypes.Council:
      return `hive-${secureRandomInt(100000) + 300000}`;
    case CommunityTypes.Journal:
      return `hive-${secureRandomInt(100000) + 200000}`;
    case CommunityTypes.Topic:
    default:
      return `hive-${secureRandomInt(100000) + 100000}`;
  }
}

function generateWif() {
  // 256-bit seed from a CSPRNG. Math.random() is ~32 bits and predictable;
  // this key controls a freshly created community account.
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  return "P" + base58.encode(sha256(seed));
}

export function CreateCommunityPage() {
  const { activeUser } = useActiveAccount();
  const addUser = useGlobalStore((s) => s.addUser);

  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [communityType, setCommunityType] = useState(CommunityTypes.Topic);
  const [username, setUsername] = useState(generateUsername(communityType));
  const [wif, setWif] = useState(generateWif());
  const [progress, setProgress] = useState("");
  const [isSetupFailed, setIsSetupFailed] = useState(false);
  const setupRef = useRef<{ code: string; creator: string; stepsDone: number } | null>(null);
  const [step, setStep] = useState(CommunityStepperSteps.INTRO);
  const [communityAccessToken, setCommunityAccessToken] = useState<string | undefined>(
    () => getAccessToken(username)
  );
  const [defaultBeneficiary, setDefaultBeneficiary] = useState<{
    username: string;
    reward: number;
  }>({ username: "", reward: 0 });

  const beneficiary = useMemo(
    () =>
      defaultBeneficiary.username && defaultBeneficiary.reward
        ? {
            account: defaultBeneficiary.username,
            weight: Math.round(defaultBeneficiary.reward * 100)
          }
        : undefined,
    [defaultBeneficiary]
  );
  const { data: fee } = useQuery({
    ...getChainPropertiesQueryOptions(),
    select: (data) => {
      const asset = parseAsset(data.account_creation_fee.toString());
      return `${numeral(asset.amount).format("0.000")} ${asset.symbol}`;
    }
  });
  const { mutateAsync: updateAccount } = useAccountUpdate(
    username,
    communityAccessToken
      ? {
          accessToken: communityAccessToken
        }
      : undefined
  );
  const { mutateAsync: hsTokenRenew } = useHsLoginRefresh();

  // Use SDK hooks directly (not web wrappers) because this flow broadcasts AS the
  // community account, not as activeUser. Web wrappers hardcode activeUser as broadcaster.
  const adapter = getWebBroadcastAdapter();
  const { mutateAsync: updateCommunity } = useUpdateCommunity(username, username, { adapter });
  const { mutateAsync: setUserRole } = useSetCommunityRole(username, username, { adapter });
  const { mutateAsync: recordActivity } = EcencyAnalytics.useRecordActivity(
    activeUser?.username,
    "community-created" as any
  );
  const updateAccountRef = useRef(updateAccount);
  const tokenWaiterRef = useRef<((token: string) => void) | null>(null);
  const communityAccessTokenRef = useRef(communityAccessToken);

  useEffect(() => {
    setUsername(generateUsername(communityType));
  }, [communityType]);

  useEffect(() => {
    setCommunityAccessToken(getAccessToken(username));
  }, [username]);

  useEffect(() => {
    updateAccountRef.current = updateAccount;
    communityAccessTokenRef.current = communityAccessToken;
    if (communityAccessTokenRef.current && tokenWaiterRef.current) {
      tokenWaiterRef.current(communityAccessTokenRef.current);
      tokenWaiterRef.current = null;
    }
  }, [communityAccessToken, updateAccount]);

  const waitForCommunityToken = useCallback(() => {
    if (communityAccessTokenRef.current) {
      return Promise.resolve(communityAccessTokenRef.current);
    }
    return new Promise<string>((resolve) => {
      tokenWaiterRef.current = resolve;
    });
  }, []);

  const setCommunityToken = useCallback(
    async (code: string) => {
      setProgress(i18next.t("communities-create.progress-user"));
      // get access token from code and create user object
      const renewOpts = await hsTokenRenew({ code });
      addUser({
        username: renewOpts.username,
        accessToken: renewOpts.access_token,
        refreshToken: renewOpts.refresh_token,
        expiresIn: renewOpts.expires_in,
        postingKey: null,
        loginType: "hivesigner"
      });
      setCommunityAccessToken(renewOpts.access_token);
    },
    [addUser, hsTokenRenew]
  );

  // Everything after account_create, which has been paid by now. A step that
  // fails is where a retry goes on; nothing here creates the account again.
  const runSetup = useCallback(async () => {
    const setup = setupRef.current;
    if (!setup) {
      return;
    }

    const steps = [
      () => setCommunityToken(setup.code),
      async () => {
        setProgress(i18next.t("communities-create.progress-role", { u: setup.creator }));
        await setUserRole({ account: setup.creator, role: "admin" });
      },
      async () => {
        setProgress(i18next.t("communities-create.progress-props"));
        await updateCommunity({
          title,
          about,
          lang: "en",
          description: "",
          flag_text: "",
          is_nsfw: false
        });
      },
      async () => {
        if (beneficiary) {
          await waitForCommunityToken();
          await updateAccountRef.current({ profile: { beneficiary } });
        }
      }
    ];

    setIsSetupFailed(false);
    try {
      for (; setup.stepsDone < steps.length; setup.stepsDone++) {
        await steps[setup.stepsDone]();
      }
    } catch (e) {
      console.error("[Community][Create] Setup step failed", e);
      setIsSetupFailed(true);
      return;
    }

    // wait 3 seconds to hivemind synchronize community data
    await delay(3000);

    recordActivity().catch(() => {});
    setStep(CommunityStepperSteps.DONE);
  }, [
    setCommunityToken,
    setUserRole,
    updateCommunity,
    title,
    about,
    beneficiary,
    recordActivity,
    waitForCommunityToken
  ]);

  const prepareCreatedCommunity = useCallback(
    async (code: string) => {
      if (!activeUser) {
        throw new Error("[Community][Create][FinalSubmit] Active user isn't provided");
      }

      setupRef.current = { code, creator: activeUser.username, stepsDone: 0 };
      setStep(CommunityStepperSteps.CREATING);
      await runSetup();
    },
    [activeUser, runSetup]
  );

  return (
    <div className="container mx-auto grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-8 lg:gap-10 xl:gap-12 items-start">
      <CommunityCreateStepper step={step} />
      {step === CommunityStepperSteps.INTRO && (
        <CommunityCreateDetailsStep
          title={title}
          setTitle={setTitle}
          about={about}
          setAbout={setAbout}
          communityType={communityType}
          setCommunityType={setCommunityType}
          onContinue={() => setStep(CommunityStepperSteps.CREATE_ACCOUNT)}
        />
      )}
      {step === CommunityStepperSteps.CREATE_ACCOUNT && (
        <CommunityCreateAccountStep
          username={username}
          setUsername={setUsername}
          fee={fee}
          wif={wif}
          defaultBeneficiary={defaultBeneficiary}
          setDefaultBeneficiary={setDefaultBeneficiary}
          onSubmit={() => setStep(CommunityStepperSteps.SIGN)}
        />
      )}
      {step === CommunityStepperSteps.SIGN && (
        <CommunityCreateSignStep
          username={username}
          wif={wif}
          fee={fee}
          title={title}
          about={about}
          beneficiary={beneficiary}
          onSubmit={prepareCreatedCommunity}
        />
      )}
      {step === CommunityStepperSteps.CREATING && (
        <CommunityCreateSetupStep
          progress={progress}
          isFailed={isSetupFailed}
          onRetry={runSetup}
        />
      )}
      {step === CommunityStepperSteps.DONE && <CommunityCreateDoneStep username={username} />}
    </div>
  );
}
