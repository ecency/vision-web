import { formatError } from "@/api/format-error";
import { updateAccountKeysCache } from "@/api/mutations/update-account-keys-cache";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { error, success } from "@/features/shared";
import { KeyOrHot } from "@/features/shared/key-or-hot";
import { Button, Modal, ModalBody, ModalHeader } from "@/features/ui";
import {
  getAccountFullQueryOptions,
  broadcastOperations,
  canRevokeFromAuthority
} from "@ecency/sdk";
import { PrivateKey } from "@ecency/sdk";
import type { FullAccount, Operation } from "@ecency/sdk";
import { getWebBroadcastAdapter } from "@/providers/sdk/web-broadcast-adapter";
import { generateMasterPassword } from "@/utils/master-password";
import { hasAnyHiveExtension } from "@/utils/hive-extensions";
import { canKeySignAuthority } from "@/utils/key-authority";
import { getLoginType } from "@/utils/user-token";
import {
  buildRevokeKeysByAuthorityOp,
  hasAllKeys,
  keysOfAccount,
  revokeRequiredAuthority
} from "./revoke-keys-op";
import {
  UilArrowLeft,
  UilCheckCircle,
  UilKeySkeleton,
  UilPadlock,
  UilSpinner,
  UilTrash
} from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Step2GenerateSeed, Step3ReviewKeys, Step4Confirm } from "./add-keys-steps";
import { NewPasswordDone } from "./add-keys-steps/new-password-done";
import {
  changeKeys,
  isRefusal,
  lastChance,
  lookForChange,
  readAccountNow,
  useIsHere
} from "./add-keys-steps/step-4-confirm";

/** "password": the add steps, but the new password takes the place of the old one. */
type Mode = "choose" | "password" | "add" | "revoke";
type AddStep = "generate" | "review" | "confirm" | "done";
type RevokeStep = "select" | "sign";
type KeyAuthority = "owner" | "active" | "posting" | "memo";

const NO_KEYS: Record<KeyAuthority, string[]> = { owner: [], active: [], posting: [], memo: [] };

interface Props {
  show: boolean;
  onHide: () => void;
  initialRevokeKey?: string;
  initialMode?: "choose" | "password";
}

export function ManageKeysDialog({
  show,
  onHide,
  initialRevokeKey,
  initialMode = "choose"
}: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;

  const { data: accountData } = useQuery({
    ...getAccountFullQueryOptions(username ?? ""),
    enabled: !!username
  });

  // The keys the new password replaces. Asked about only when there may be others
  // than those of the old password: a wallet's, or an account several people sign for.
  const authorities = accountData && [accountData.owner, accountData.active, accountData.posting];
  const hasOtherKeys = !!authorities?.some(
    (auth) => auth.key_auths.length !== 1 || auth.weight_threshold !== 1
  );
  const allKeys = accountData ? keysOfAccount(accountData) : NO_KEYS;
  // Other accounts that may sign for this one keep that with a new password.
  const otherAccounts = accountData
    ? [...accountData.owner.account_auths, ...accountData.active.account_auths].map(
        ([name]) => `@${name}`
      )
    : [];
  // One password cannot stand in for a wallet, nor for the signatures of several people.
  const canReplacePassword =
    getLoginType(username ?? "") !== "metamask" &&
    !!authorities?.every((auth) => auth.weight_threshold === 1);

  // Can only show the revoke option if at least one authority has enough
  // weight to survive removing a key (respects multisig weight_threshold).
  const canRevoke = accountData
    ? [accountData.owner, accountData.active, accountData.posting].some((auth) =>
        auth.key_auths.length > 1 &&
        auth.key_auths.some(([key]) => {
          const without = new Set([String(key)]);
          return canRevokeFromAuthority(auth, without);
        })
      )
    : false;

  const [mode, setMode] = useState<Mode>("choose");

  // Add flow state
  const [addStep, setAddStep] = useState<AddStep>("generate");
  // Kept here, not in its step: the step unmounts, and coming back to it must
  // show the password the user may have saved already.
  const [masterPassword, setMasterPassword] = useState("");
  const [downloadedFor, setDownloadedFor] = useState("");
  const downloadMark = `${username} ${masterPassword}`;
  const [keysToRevokeByAuthority, setKeysToRevokeByAuthority] = useState(NO_KEYS);
  // What the user was asked about, and the answer: it is still there after "Back", as long as the
  // account has no other keys by then.
  const [knownKeys, setKnownKeys] = useState(NO_KEYS);
  const [reviewedKeys, setReviewedKeys] = useState<Record<KeyAuthority, string[]>>();
  const isReviewed = hasAllKeys(knownKeys, allKeys);
  // The keys were changed elsewhere meanwhile: then also a single one is asked about.
  const [isChangedElsewhere, setIsChangedElsewhere] = useState(false);

  // Revoke flow state
  const [revokeStep, setRevokeStep] = useState<RevokeStep>("select");
  const [revokeKeysMap, setRevokeKeysMap] = useState(NO_KEYS);

  // Reset state when modal opens/closes or initialRevokeKey changes
  useEffect(() => {
    if (show) {
      if (initialRevokeKey) {
        setMode("revoke");
        setRevokeStep("select");
      } else {
        setMode(initialMode);
      }
      setAddStep("generate");
      setMasterPassword(initialMode === "password" ? generateMasterPassword() : "");
      setDownloadedFor("");
      setKeysToRevokeByAuthority(NO_KEYS);
      setReviewedKeys(undefined);
      setIsChangedElsewhere(false);
      setRevokeKeysMap(NO_KEYS);
    }
  }, [show, initialRevokeKey, initialMode]);

  // While a change is on its way the dialog stays: closed, it could not say
  // whether the old or the new password works now.
  const isApplying = useRef(false);
  useEffect(() => {
    if (show) isApplying.current = false;
  }, [show]);
  const handleClose = useCallback(() => {
    if (!isApplying.current) onHide();
  }, [onHide]);

  const getTitle = () => {
    if (mode === "choose") return i18next.t("permissions.manage-keys.title");
    if (mode === "password") return i18next.t("permissions.new-password.title");
    if (mode === "add") return i18next.t("permissions.manage-keys.add-title");
    return i18next.t("permissions.manage-keys.revoke-title");
  };

  const hasReview = mode === "add" || hasOtherKeys || isChangedElsewhere;

  // Total keys being revoked
  const getRevokeCount = () =>
    Object.values(revokeKeysMap).reduce((sum, keys) => sum + keys.length, 0);

  return (
    <Modal centered={true} show={show} onHide={handleClose} dismissViaOnHide={true}>
      <ModalHeader closeButton={true}>{getTitle()}</ModalHeader>
      <ModalBody>
        {mode === "choose" && (
          <ActionChooser
            canReplacePassword={canReplacePassword}
            canRevoke={canRevoke}
            onAdd={(mode) => {
              setMasterPassword((password) => password || generateMasterPassword());
              // Each way has its own answer about the old keys.
              setReviewedKeys(undefined);
              setMode(mode);
            }}
            onRevoke={() => {
              setMode("revoke");
              setRevokeStep("select");
            }}
          />
        )}

        {(mode === "add" || mode === "password") && (
          <AddFlow
            username={username!}
            replacesPassword={mode === "password"}
            isLoading={!accountData}
            hasReview={hasReview}
            otherAccounts={otherAccounts}
            canGoBack={initialMode === "choose"}
            addStep={addStep}
            masterPassword={masterPassword}
            keysToRevokeByAuthority={keysToRevokeByAuthority}
            knownKeys={knownKeys}
            reviewedKeys={isReviewed ? reviewedKeys : undefined}
            isDownloaded={downloadedFor === downloadMark}
            onRegenerate={() => setMasterPassword(generateMasterPassword())}
            onGenerateNext={() => {
              setDownloadedFor(downloadMark);
              if (hasReview) {
                setAddStep("review");
                return;
              }
              setKeysToRevokeByAuthority(allKeys);
              setKnownKeys(allKeys);
              setAddStep("confirm");
            }}
            onReviewNext={(keys) => {
              setKeysToRevokeByAuthority(keys);
              setReviewedKeys(keys);
              setKnownKeys(allKeys);
              setAddStep("confirm");
            }}
            onBack={() => {
              if (addStep === "generate") setMode("choose");
              else if (addStep === "review") setAddStep("generate");
              else if (addStep === "confirm") setAddStep(hasReview ? "review" : "generate");
            }}
            onKeysChanged={() => setIsChangedElsewhere(true)}
            onApplying={(value) => (isApplying.current = value)}
            onSuccess={() => (mode === "password" ? setAddStep("done") : handleClose())}
            onClose={handleClose}
          />
        )}

        {mode === "revoke" && (
          <RevokeFlow
            username={username!}
            revokeStep={revokeStep}
            revokeKeysMap={revokeKeysMap}
            revokeCount={getRevokeCount()}
            initialSelectedKey={initialRevokeKey}
            onSelectNext={(keys) => {
              setRevokeKeysMap(keys);
              setRevokeStep("sign");
            }}
            onBack={() => {
              if (revokeStep === "select") {
                if (initialRevokeKey) {
                  handleClose();
                } else {
                  setMode("choose");
                }
              } else {
                setRevokeStep("select");
              }
            }}
            onDone={handleClose}
          />
        )}
      </ModalBody>
    </Modal>
  );
}

// --- Action Chooser ---

function ActionChooser({
  canReplacePassword,
  canRevoke,
  onAdd,
  onRevoke
}: {
  canReplacePassword: boolean;
  canRevoke: boolean;
  onAdd: (mode: "add" | "password") => void;
  onRevoke: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm opacity-75 mb-2">
        {i18next.t("permissions.manage-keys.choose-title")}
      </div>

      {canReplacePassword && (
        <button
          className="flex items-start gap-4 p-4 rounded-lg border border-[--border-color] hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/10 transition-colors text-left"
          onClick={() => onAdd("password")}
        >
          <UilPadlock className="size-8 text-blue-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-gray-900 dark:text-white">
              {i18next.t("permissions.new-password.title")}
            </div>
            <div className="text-sm opacity-75 mt-1">
              {i18next.t("permissions.new-password.description")}
            </div>
          </div>
        </button>
      )}

      <button
        className="flex items-start gap-4 p-4 rounded-lg border border-[--border-color] hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/10 transition-colors text-left"
        onClick={() => onAdd("add")}
      >
        <UilKeySkeleton className="size-8 text-blue-500 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-gray-900 dark:text-white">
            {i18next.t("permissions.manage-keys.add-title")}
          </div>
          <div className="text-sm opacity-75 mt-1">
            {i18next.t("permissions.manage-keys.add-description")}
          </div>
        </div>
      </button>

      {canRevoke && (
        <button
          className="flex items-start gap-4 p-4 rounded-lg border border-[--border-color] hover:border-red-400 dark:hover:border-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors text-left"
          onClick={onRevoke}
        >
          <UilTrash className="size-8 text-red-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-gray-900 dark:text-white">
              {i18next.t("permissions.manage-keys.revoke-title")}
            </div>
            <div className="text-sm opacity-75 mt-1">
              {i18next.t("permissions.manage-keys.revoke-description")}
            </div>
          </div>
        </button>
      )}
    </div>
  );
}

// --- Add Flow ---

function AddFlow({
  username,
  replacesPassword,
  isLoading,
  hasReview,
  otherAccounts,
  canGoBack,
  addStep,
  masterPassword,
  keysToRevokeByAuthority,
  knownKeys,
  reviewedKeys,
  isDownloaded,
  onRegenerate,
  onGenerateNext,
  onReviewNext,
  onBack,
  onKeysChanged,
  onApplying,
  onSuccess,
  onClose
}: {
  username: string;
  replacesPassword: boolean;
  isLoading: boolean;
  hasReview: boolean;
  otherAccounts: string[];
  canGoBack: boolean;
  addStep: AddStep;
  masterPassword: string;
  keysToRevokeByAuthority: Record<KeyAuthority, string[]>;
  knownKeys: Record<KeyAuthority, string[]>;
  reviewedKeys?: Record<KeyAuthority, string[]>;
  isDownloaded: boolean;
  onRegenerate: () => void;
  onGenerateNext: () => void;
  onReviewNext: (keys: Record<KeyAuthority, string[]>) => void;
  onBack: () => void;
  onKeysChanged: () => void;
  onApplying: (isApplying: boolean) => void;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const steps = [
    replacesPassword
      ? i18next.t("permissions.new-password.step")
      : i18next.t("permissions.add-keys.stepper.generate-seed"),
    ...(hasReview ? [i18next.t("permissions.add-keys.stepper.review-keys")] : []),
    i18next.t("permissions.add-keys.stepper.confirm")
  ];

  const currentStepIndex =
    addStep === "generate" ? 0 : addStep === "review" ? 1 : steps.length - 1;

  if (addStep === "done") {
    return (
      <NewPasswordDone username={username} masterPassword={masterPassword} onClose={onClose} />
    );
  }

  return (
    <div>
      <StepIndicator steps={steps} currentStep={currentStepIndex} />
      <div className="mt-4">
        {addStep === "generate" && (
          <Step2GenerateSeed
            username={username}
            masterPassword={masterPassword}
            isDownloaded={isDownloaded}
            replacesPassword={replacesPassword}
            isLoading={replacesPassword && isLoading}
            onRegenerate={onRegenerate}
            onNext={onGenerateNext}
            onBack={canGoBack ? onBack : undefined}
          />
        )}
        {addStep === "review" && (
          <Step3ReviewKeys
            mode="add"
            initialKeys={reviewedKeys}
            replacesPassword={replacesPassword}
            onNext={onReviewNext}
            onBack={onBack}
          />
        )}
        {addStep === "confirm" && replacesPassword && otherAccounts.length > 0 && (
          <p className="text-sm mb-4">
            {i18next.t("permissions.new-password.other-accounts", {
              accounts: [...new Set(otherAccounts)].join(", ")
            })}
          </p>
        )}
        {addStep === "confirm" && (
          <Step4Confirm
            masterPassword={masterPassword}
            keysToRevokeByAuthority={keysToRevokeByAuthority}
            replacesPassword={replacesPassword}
            knownKeys={replacesPassword ? knownKeys : undefined}
            onKeysChanged={onKeysChanged}
            onApplying={onApplying}
            onBack={onBack}
            onSuccess={onSuccess}
          />
        )}
      </div>
    </div>
  );
}

// --- Revoke Flow ---

function RevokeFlow({
  username,
  revokeStep,
  revokeKeysMap,
  revokeCount,
  initialSelectedKey,
  onSelectNext,
  onBack,
  onDone
}: {
  username: string;
  revokeStep: RevokeStep;
  revokeKeysMap: Record<KeyAuthority, string[]>;
  revokeCount: number;
  initialSelectedKey?: string;
  onSelectNext: (keys: Record<KeyAuthority, string[]>) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const steps = [
    i18next.t("permissions.manage-keys.revoke-step-select"),
    i18next.t("permissions.manage-keys.revoke-step-sign")
  ];

  const currentStepIndex = revokeStep === "select" ? 0 : 1;

  return (
    <div>
      <StepIndicator steps={steps} currentStep={currentStepIndex} />
      <div className="mt-4">
        {revokeStep === "select" && (
          <Step3ReviewKeys
            mode="revoke"
            initialSelectedKey={initialSelectedKey}
            onNext={onSelectNext}
            onBack={onBack}
          />
        )}
        {revokeStep === "sign" && (
          <RevokeConfirmStep
            username={username}
            keysToRevoke={revokeKeysMap}
            revokeCount={revokeCount}
            onBack={onBack}
            onDone={onDone}
          />
        )}
      </div>
    </div>
  );
}

// --- Revoke Confirm Step ---

function RevokeConfirmStep({
  username,
  keysToRevoke,
  revokeCount,
  onBack,
  onDone
}: {
  username: string;
  keysToRevoke: Record<KeyAuthority, string[]>;
  revokeCount: number;
  onBack: () => void;
  onDone: () => void;
}) {
  // The operation removes each key only from the authorities it was ticked
  // in; it needs owner authority only when an owner key goes.
  const requiredAuthority = revokeRequiredAuthority(keysToRevoke);

  const queryClient = useQueryClient();
  const isHere = useIsHere();
  const [phase, setPhase] = useState<"form" | "revoking" | "done">("form");

  type Sign = (op: Operation, account: FullAccount) => Promise<unknown> | undefined;

  // Awaited by the key field, which takes no other click until then.
  const revoke = (sign: Sign, by: "key" | "extension" | "metamask") => {
    const isInExtension = by === "extension" && hasAnyHiveExtension();
    return changeKeys(
      username,
      () => revokeNow(sign, by === "extension", isInExtension || by === "key"),
      isInExtension
    );
  };

  const revokeNow = async (sign: Sign, isByExtension: boolean, isSignedLater: boolean) => {
    const freshAccount = () => readAccountNow(queryClient, username);
    const isRevoked = (account: FullAccount) => {
      const now = keysOfAccount(account);
      return (["owner", "active", "posting"] as const).every(
        (authority) => !keysToRevoke[authority].some((key) => now[authority].includes(key))
      );
    };
    const handleDone = () => {
      // Optimistic cache update + background refetch
      updateAccountKeysCache(queryClient, username, { revokeMap: keysToRevoke });
      setPhase("done");
      success(i18next.t("permissions.manage-keys.revoke-success"));
      // Closed by the user before, it would close the next one.
      setTimeout(() => isHere.current && onDone(), 1500);
    };
    const sayNotDone = (isKnown: boolean) =>
      error(
        i18next.t(
          isKnown
            ? "permissions.manage-keys.revoke-not-done"
            : "permissions.manage-keys.revoke-unclear",
          { username }
        )
      );
    setPhase("revoking");
    const account = await freshAccount().catch(() => null);
    // An earlier try got through after all.
    if (account && isRevoked(account)) return handleDone();
    if (!isHere.current) return sayNotDone(!!account);
    if (!account) {
      setPhase("form");
      error(i18next.t("permissions.add-keys.step1.error-account-not-loaded"));
      return;
    }
    let refusal: unknown;
    let isDone = false;
    let isWaiting = false;
    let until = lastChance();
    try {
      const sent = sign(buildRevokeKeysByAuthorityOp(account, keysToRevoke), account);
      if (!sent) {
        setPhase("form");
        return;
      }
      const answer = (await sent) as { block_num?: number; expired?: boolean } | undefined;
      isDone = !answer?.expired && (answer?.block_num ?? 0) > 0;
      // Without a block, as of a wallet, or with 0: it was taken, and may still wait for one.
      isWaiting = !isDone && !answer?.expired;
    } catch (err) {
      // An extension sends it as well, and its words are all there is: "cancelled" looks like the rest.
      if (isByExtension || isRefusal(err)) refusal = err;
    }
    // Its user took their time, or a phone slept before it was signed.
    if (isSignedLater && Date.now() > until) until = lastChance();
    const accountNow = isDone
      ? null
      : await lookForChange(freshAccount, isRevoked, refusal ? 0 : until);
    if (isDone || (accountNow && isRevoked(accountNow))) return handleDone();
    setPhase("form");
    if (refusal) {
      error(...formatError(refusal));
      return;
    }
    // The nodes that were asked may be behind the one that knew it.
    sayNotDone(!!accountNow && !isWaiting);
  };

  // Direct key signing. Check the typed key against the account first, so a
  // posting/active key pasted for an owner-level revoke gets a precise
  // message instead of a chain rejection.
  const handleSignByKey = (privateKey: PrivateKey) => {
    const sign: Sign = (op, account) => {
      if (canKeySignAuthority(account, privateKey.createPublic().toString(), requiredAuthority)) {
        return broadcastOperations([op], privateKey);
      }
      error(
        i18next.t("permissions.keys.error-key-authority", {
          authority: i18next.t(`manage-authorities.${requiredAuthority}`),
          defaultValue: "The key you entered does not have {{authority}} authority on this account."
        })
      );
      return undefined;
    };
    return revoke(sign, "key");
  };

  // Keychain/MetaMask signing - broadcasts via adapter
  const signByWallet: Sign = (op) =>
    getWebBroadcastAdapter().broadcastWithKeychain!(username, [op], requiredAuthority);

  if (phase === "done") {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <UilCheckCircle className="size-16 text-green-500" />
        <h3 className="text-xl font-semibold">
          {i18next.t("permissions.manage-keys.revoke-success")}
        </h3>
      </div>
    );
  }

  return (
    <>
      {phase === "revoking" && (
        <div className="flex flex-col items-center gap-4 py-8" role="status">
          <UilSpinner className="size-16 animate-spin opacity-50" />
          <h3 className="text-xl font-semibold">
            {i18next.t("permissions.add-keys.step4.applying")}
          </h3>
          <p className="text-sm opacity-75">
            {i18next.t("permissions.add-keys.step4.please-wait")}
          </p>
        </div>
      )}
      {/* Hidden, not gone: what was typed is still there for another try. */}
      <div className={phase === "revoking" ? "hidden" : "flex flex-col gap-4"}>
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <h3 className="font-semibold text-red-900 dark:text-red-100 mb-2">
            {i18next.t("permissions.manage-keys.revoke-confirm-title")}
          </h3>
          <p className="text-sm text-red-800 dark:text-red-200">
            {i18next.t("permissions.manage-keys.revoke-confirm-description")}
          </p>
        </div>

        <div className="bg-white dark:bg-dark-200 border border-[--border-color] rounded-lg p-4">
          <div className="text-xs opacity-50 uppercase mb-1">
            {i18next.t("permissions.add-keys.step4.revoking")}
          </div>
          <div className="text-sm text-red-600 dark:text-red-400">
            {i18next.t("permissions.manage-keys.revoke-count", { count: revokeCount })}
          </div>
        </div>

        <KeyOrHot
          inProgress={phase === "revoking"}
          onKey={handleSignByKey}
          onKc={() => revoke(signByWallet, "extension")}
          onMetaMask={() => revoke(signByWallet, "metamask")}
          authority={requiredAuthority}
        />

        <div className="flex justify-start mt-2">
          <Button appearance="gray-link" icon={<UilArrowLeft />} onClick={onBack}>
            {i18next.t("g.back")}
          </Button>
        </div>
      </div>
    </>
  );
}

// --- Shared Step Indicator ---

function StepIndicator({ steps, currentStep }: { steps: string[]; currentStep: number }) {
  return (
    <div className="flex items-start justify-between mb-2 px-4">
      {steps.map((step, index) => {
        const isActive = index === currentStep;
        const isCompleted = index < currentStep;

        return (
          <div key={index} className="flex items-start flex-1">
            <div className="flex flex-col items-center flex-1">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold transition-colors ${
                  isCompleted
                    ? "bg-green-500 text-white"
                    : isActive
                      ? "bg-blue-500 text-white"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400"
                }`}
              >
                {index + 1}
              </div>
              <div
                className={`text-xs mt-1 text-center transition-colors ${
                  isActive
                    ? "text-blue-600 dark:text-blue-400 font-semibold"
                    : "text-gray-500 dark:text-gray-400"
                }`}
              >
                {step}
              </div>
            </div>
            {index < steps.length - 1 && (
              <div
                className={`h-0.5 mt-4 flex-1 transition-colors ${
                  isCompleted ? "bg-green-500" : "bg-gray-200 dark:bg-gray-700"
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
