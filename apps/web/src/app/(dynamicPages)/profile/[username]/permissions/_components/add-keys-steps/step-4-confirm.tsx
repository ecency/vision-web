import { formatError } from "@/api/format-error";
import { updateAccountKeysCache } from "@/api/mutations/update-account-keys-cache";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { error, info, success } from "@/features/shared";
import { KeyOrHot } from "@/features/shared/key-or-hot";
import { Button } from "@/features/ui";
import { ModalContext } from "@/features/ui/modal/modal-context";
import { getAccountFullQueryOptions, dedupeAndSortKeyAuths } from "@ecency/sdk";
import type { FullAccount } from "@ecency/sdk";
import { deriveHiveMasterPasswordKeys } from "@ecency/sdk/wallets";
import { PrivateKey } from "@ecency/sdk";
import type { Operation } from "@ecency/sdk";
import type { Authority } from "@ecency/sdk";
import {
  UilArrowLeft,
  UilCheckCircle,
  UilCopyAlt,
  UilSpinner
} from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useCopyToClipboard } from "react-use";
import { useKeyDerivationStore } from "../../_hooks";
import { useKeepSignedIn } from "../../_hooks/use-keep-signed-in";
import { QueryIdentifiers } from "@/core/react-query";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { getWebBroadcastAdapter } from "@/providers/sdk/web-broadcast-adapter";
import { broadcastOperations } from "@ecency/sdk";
import { canKeySignAuthority } from "@/utils/key-authority";
import { hasAllKeys, keysOfAccount } from "../revoke-keys-op";

type KeyAuthority = "owner" | "active" | "posting" | "memo";

/** A signed transaction can still get into a block for that long. */
const TRANSACTION_LIFE_MS = 60_000;
/** That, and the time to read the block it refers to before, or for a clock or a node that is a bit
 * off. */
const LAST_CHANCE_MS = TRANSACTION_LIFE_MS + 30_000;
const CHECK_INTERVAL_MS = 3_000;
/** That, and the time to sign, send and read. Only a wallet that never answers takes longer, as
 * Keychain's app does. */
const LONGEST_CHANGE_MS = LAST_CHANCE_MS + 30_000;

/** The accounts with a change on its way, also when its dialog was left. */
const underway = new Map<string, object>();

/** The new owner keys that a change was signed for, also by a step that is gone since, and until when
 * that can get on the chain. */
const signedFor = new Map<string, number>();

/** One change of keys at a time. Each is built from the keys as they are: one that is still open would
 * undo the next, and nobody could tell whose keys the account has in the end. Not queued: a queued one
 * would be signed later on, unseen or when the first one had failed.
 *
 * `isInExtension`: signed in the window of an extension, which answers also when it is closed. It can
 * stay open for as long as its user likes, and still send the change then. */
export const changeKeys = async (
  username: string,
  change: () => Promise<unknown>,
  isInExtension = false
) => {
  if (underway.has(username)) {
    error(i18next.t("permissions.add-keys.step4.earlier-open", { username }));
    return;
  }
  const mine = {};
  const end = () => underway.get(username) === mine && underway.delete(username);
  underway.set(username, mine);
  if (!isInExtension) setTimeout(end, LONGEST_CHANGE_MS);
  try {
    await change();
  } finally {
    end();
  }
};

/** The user, the wallet or the chain said no. Every other error leaves open whether the change went
 * through. */
export const isRefusal = (thrown: unknown) => {
  const err = thrown as { name?: string; code?: number; message?: string } | undefined;
  const message = String(err?.message ?? "");
  // A wallet that says why it fails has not signed, so nothing was sent.
  const code = Number(err?.code);
  const isOfWallet = err?.name !== "RPCError" && (code < 0 || (code >= 4000 && code < 5000));
  return (
    (isOfWallet && !!message) ||
    ((err?.code === -32003 ||
      /Assert Exception|missing (required|owner)|MetaMask not found/i.test(message)) &&
      // Of one node only: it is behind or busy, its clock is ahead, or it is not made for this. The one
      // that was asked before may have passed the change on.
      !/expir|tapos|could not find|unable to acquire/i.test(message))
  );
};

/** Asked without a connection it fails, instead of waiting for one behind a dialog that may be closed
 * by then, and it is asked also when the clock was set back since the last read (with 0 that one is
 * still new). Under a key of its own: the read of the page may wait for a connection, and when that one
 * is cancelled, as signing out does, it answers with what was known before. */
export const readAccountNow = async (queryClient: QueryClient, username: string) => {
  const options = getAccountFullQueryOptions(username);
  const account = await queryClient.fetchQuery({
    ...options,
    queryKey: [...options.queryKey, "asked-now"] as unknown as typeof options.queryKey,
    staleTime: -Infinity,
    gcTime: 0,
    networkMode: "always"
  });
  if (account) queryClient.setQueryData(options.queryKey, account);
  return account;
};

/** Neither an error nor an answer says what happened: a node can fail after it passed the change on,
 * and it can take one that no block has room for in time. Told the wrong thing, the user may throw
 * away the only password that works. The account knows. */
export const lookForChange = async (
  read: () => Promise<FullAccount | null | undefined>,
  isDone: (account: FullAccount) => boolean,
  until: number,
  onWaiting?: () => void
) => {
  let account = await read().catch(() => null);
  for (let tries = 1; !(account && isDone(account)) && Date.now() < until; tries++) {
    // The first look can be a block too early.
    if (tries > 1) onWaiting?.();
    await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL_MS));
    account = await read().catch(() => null);
  }
  return account;
};

/** How long a change that is signed now can still get on the chain. */
export const lastChance = () => Date.now() + LAST_CHANCE_MS;

/** The same once an answer or an error is there. Its time begins when it is signed, and a phone that slept
 * did that late. */
export const lastChanceAfter = (failure: unknown, until: number) => {
  const { message = "" } = (failure ?? {}) as Partial<Error>;
  // The chain itself said that its time is over.
  if (message.includes("did not go through")) return until;
  // The SDK and the wallet's adapter waited until 10 s after its end, by a clock that may be ahead.
  if (message.includes("Broadcast timed out")) return Math.max(until, Date.now() + 20_000);
  return Date.now() < until - TRANSACTION_LIFE_MS ? until : lastChance();
};

/** Whether the step is still on the screen, in a dialog that does not fade out. Left while the account
 * is read, nothing is sent any more; left later, the outcome is a message on whatever page is open. */
export const useIsHere = () => {
  const { show } = useContext(ModalContext);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = show !== false;
    return () => {
      isHere.current = false;
    };
  }, [show]);
  return isHere;
};

interface Props {
  masterPassword: string;
  keysToRevokeByAuthority: Record<KeyAuthority, string[]>;
  /** The new password takes the place of the old one, and a screen of its own says so. */
  replacesPassword?: boolean;
  /** The keys the user was asked about: another one on the account needs asking again. */
  knownKeys?: Record<KeyAuthority, string[]>;
  onKeysChanged?: () => void;
  /** Whether the change is on its way to the chain */
  onApplying?: (isApplying: boolean) => void;
  onBack: () => void;
  onSuccess: () => void;
}

/** Not every browser saves a file: here the password can still be copied by hand. */
export function PasswordBox({ password }: { password: string }) {
  const [_, copy] = useCopyToClipboard();

  return (
    <div className="flex items-center gap-2 border border-[--border-color] p-4 rounded-xl">
      <span className="font-mono text-sm break-all">{password}</span>
      <Button
        icon={<UilCopyAlt />}
        appearance="gray-link"
        size="sm"
        onClick={() => {
          copy(password);
          success(i18next.t("communities-create.password-copied"));
        }}
        aria-label={i18next.t("manage-authorities.copy")}
      />
    </div>
  );
}

export function Step4Confirm({
  masterPassword,
  keysToRevokeByAuthority,
  replacesPassword,
  knownKeys,
  onKeysChanged,
  onApplying,
  onBack,
  onSuccess
}: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;

  if (!username) {
    throw new Error("Cannot confirm key update without an active user");
  }

  const keys = useMemo(
    () => deriveHiveMasterPasswordKeys(username, masterPassword),
    [username, masterPassword]
  );

  const setMultipleDerivations = useKeyDerivationStore((state) => state.setMultipleDerivations);
  const keepSignedIn = useKeepSignedIn(username);
  // "unclear": the change may be on the chain, and nobody could be asked.
  const [phase, setPhaseState] = useState<"form" | "applying" | "checking" | "unclear">("form");
  const setPhase = (value: typeof phase) => {
    setPhaseState(value);
    // Left, it has no say in whether the next dialog can be closed.
    if (isHere.current) onApplying?.(value === "applying" || value === "checking");
  };
  const isHere = useIsHere();
  // The same password may go on from there.
  const isBack = useRef(false);
  // The keys the change was built on.
  const keysBefore = useRef<Record<KeyAuthority, string[]> | null>(null);
  // The chain said that it took the change, or only that it knows it. Kept for "Check again", which may
  // ask a node that is behind.
  const taken = useRef<"in-block" | "known" | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const queryClient = useQueryClient();

  // Build from a fresh read, so keys rotated elsewhere since the page loaded
  // are neither re-added nor missed by the preflight.
  const freshAccount = () => readAccountNow(queryClient, username);

  const buildAccountUpdateOp = (account: FullAccount): Operation => {
    const newKeys = {
      owner: PrivateKey.fromString(keys.owner),
      active: PrivateKey.fromString(keys.active),
      posting: PrivateKey.fromString(keys.posting),
      memo_key: PrivateKey.fromString(keys.memo)
    };

    const prepareAuth = (keyName: "owner" | "active" | "posting") => {
      const auth: Authority = JSON.parse(JSON.stringify(account[keyName]));
      const keysToRevoke = keysToRevokeByAuthority[keyName] || [];
      const existingKeys = auth.key_auths.filter(([key]) => !keysToRevoke.includes(key.toString()));
      auth.key_auths = dedupeAndSortKeyAuths(existingKeys, [
        [newKeys[keyName].createPublic().toString(), 1]
      ]);
      return auth;
    };

    return [
      "account_update",
      {
        account: username,
        json_metadata: account.json_metadata,
        owner: prepareAuth("owner"),
        active: prepareAuth("active"),
        posting: prepareAuth("posting"),
        memo_key: newKeys.memo_key.createPublic().toString()
      }
    ] as unknown as Operation;
  };

  const hasNewOwnerKey = (account: FullAccount) =>
    keysOfAccount(account).owner.includes(keys.ownerPubkey);

  /** Whether the account is as the change makes it. */
  const isChanged = (account: FullAccount) => {
    // The chain took the change as a whole: what differs came later.
    if (taken.current === "in-block") return hasNewOwnerKey(account);
    const now = keysOfAccount(account);
    const added = { owner: keys.ownerPubkey, active: keys.activePubkey, posting: keys.postingPubkey };
    return (
      account.memo_key === keys.memoPubkey &&
      (["owner", "active", "posting"] as const).every(
        (authority) =>
          now[authority].includes(added[authority]) &&
          !now[authority].some(
            (key) => key !== added[authority] && keysToRevokeByAuthority[authority]?.includes(key)
          )
      )
    );
  };

  /** Whether the new password may take the place of everything on the account as it is now. */
  const isAsKnown = (account: FullAccount) =>
    !knownKeys ||
    (hasAllKeys(knownKeys, keysOfAccount(account)) &&
      [account.owner, account.active, account.posting].every(
        (auth) => auth.weight_threshold === 1
      ));

  const isAsBefore = (account: FullAccount) => {
    const keysNow = keysOfAccount(account);
    const before = keysBefore.current ?? keysNow;
    return hasAllKeys(before, keysNow) && hasAllKeys(keysNow, before);
  };

  // Another change may have begun since, for this account or another one: it names the account, and
  // says only what stays true of the password that was saved for this one.
  // They tell which password works, so they stay until they are closed.
  const untilClosed = () => ({ action: { label: i18next.t("g.close"), onClick: () => {} } });
  type Left = "left-failed" | "left-unclear";
  const sayAfterwards = (outcome: Left) =>
    error(i18next.t(`permissions.new-password.${outcome}`, { username }), undefined, untilClosed());
  const sayUnclear = () => {
    setPhase("unclear");
    if (!isHere.current) sayAfterwards("left-unclear");
  };

  /** What was signed for this password, now or before, can still get on the chain. */
  const canStillCome = () => Date.now() < (signedFor.get(keys.ownerPubkey) ?? 0);

  type Sign = (op: Operation, account: FullAccount) => Promise<unknown> | undefined;

  // Awaited by the key field, which takes no other click until then.
  const apply = (sign: Sign) =>
    changeKeys(username, () => applyNow(sign).catch(sayUnclear));

  const applyNow = async (sign: Sign) => {
    const sayLeft = (outcome: Left) =>
      isBack.current ? undefined : sayAfterwards(outcome);
    const isSignedFor = signedFor.has(keys.ownerPubkey);
    if (!isHere.current && !isSignedFor) return sayLeft("left-failed");
    setPhase("applying");
    taken.current = null;
    const account = await freshAccount().catch(() => null);
    // An earlier try got through after all.
    if (account && isChanged(account)) return handleSuccess();
    // Nothing was signed now, but maybe before: then only the account knows, and not before its time.
    if (!isHere.current) {
      const mayWork = account ? hasNewOwnerKey(account) : isSignedFor;
      return sayLeft(canStillCome() || mayWork ? "left-unclear" : "left-failed");
    }
    if (!account) {
      setPhase("form");
      error(i18next.t("permissions.add-keys.step1.error-account-not-loaded"));
      return;
    }
    if (!isAsKnown(account)) {
      setPhase("form");
      onKeysChanged?.();
      error(i18next.t("permissions.new-password.keys-changed"));
      return;
    }
    let until = lastChance();
    let failure: unknown;
    const signedBefore = signedFor.get(keys.ownerPubkey);
    try {
      const op = buildAccountUpdateOp(account);
      keysBefore.current = keysOfAccount(account);
      const sent = sign(op, account);
      if (!sent) {
        setPhase("form");
        return;
      }
      signedFor.set(keys.ownerPubkey, until);
      const answer = (await sent) as { block_num?: number; expired?: boolean } | undefined;
      // 0: the chain knows this very change, but not from which block.
      if (typeof answer?.block_num === "number" && !answer.expired) {
        taken.current = answer.block_num > 0 ? "in-block" : "known";
      }
    } catch (err) {
      failure = err;
    }
    const isRefused = isRefusal(failure);
    const isOfNode = (failure as Error | undefined)?.name === "RPCError";
    if (!isRefused || isOfNode) {
      signedFor.set(keys.ownerPubkey, (until = lastChanceAfter(failure, until)));
    } else {
      // A wallet that refuses has signed nothing. What was signed before stays.
      if (signedBefore) signedFor.set(keys.ownerPubkey, signedBefore);
      else signedFor.delete(keys.ownerPubkey);
    }
    // A node speaks for itself: one that was asked before may have passed the change on. Somebody who is
    // here can try again. Somebody who left is told once, so not before that is known.
    if (isRefused && (isHere.current || !isOfNode)) {
      return findOut(0, () => error(...formatError(failure)));
    }
    return findOut(until);
  };

  const findOut = async (until: number, onRefused?: () => void) => {
    const account = await lookForChange(freshAccount, isChanged, until, () =>
      setPhase("checking")
    );
    if (account && isChanged(account)) return handleSuccess();
    // Without the new keys after all: the nodes that were asked are behind.
    if (taken.current || (!account && !onRefused)) {
      return sayUnclear();
    }
    setPhase("form");
    if (!isHere.current) {
      const mayWork =
        canStillCome() ||
        (account ? hasNewOwnerKey(account) : signedFor.has(keys.ownerPubkey));
      sayAfterwards(mayWork ? "left-unclear" : "left-failed");
    } else if (onRefused) onRefused();
    else if (account && !isAsBefore(account)) {
      onKeysChanged?.();
      error(i18next.t("permissions.new-password.keys-changed"));
    } else {
      error(i18next.t("permissions.add-keys.step4.not-changed"));
    }
  };

  const handleSuccess = () => {
    try {
      rememberNewKeys();
    } catch {
      // The change is on the chain, whatever this browser has room for.
    }
    // The password from the sign-up is history.
    queryClient.setQueryData([QueryIdentifiers.FIRST_PASSWORD, username], false);

    if (!isHere.current) {
      info(i18next.t("permissions.new-password.done-saved", { username }), undefined, untilClosed());
      return;
    }
    onApplying?.(false);
    if (replacesPassword) {
      onSuccess();
      return;
    }
    setIsComplete(true);
    success(i18next.t("permissions.keys.key-created"));
    // Closed by the user before, it would close the next one.
    setTimeout(() => isHere.current && onSuccess(), 1500);
  };

  const rememberNewKeys = () => {
    // Optimistic cache update + background refetch
    updateAccountKeysCache(queryClient, username, {
      addMap: {
        owner: keys.ownerPubkey,
        active: keys.activePubkey,
        posting: keys.postingPubkey
      },
      memoKey: keys.memoPubkey,
      revokeMap: keysToRevokeByAuthority
    });
    keepSignedIn(keys, keysToRevokeByAuthority);
    setMultipleDerivations(username, {
      [keys.ownerPubkey]: "master-password",
      [keys.activePubkey]: "master-password",
      [keys.postingPubkey]: "master-password",
      [keys.memoPubkey]: "master-password"
    });
  };

  // Sign with private key (entered directly). account_update with an owner
  // field needs owner authority; check the typed key against the account
  // before broadcasting, so a pasted WIF of a weaker key (active, or the new
  // owner key from the downloaded file) gets a precise message instead of a
  // chain rejection. A master password or seed that matches nothing never
  // gets here: KeyInput already rejects it.
  const handleSignByKey = (privateKey: PrivateKey) => {
    const sign: Sign = (op, account) => {
      if (canKeySignAuthority(account, privateKey.createPublic().toString(), "owner")) {
        return broadcastOperations([op], privateKey);
      }
      error(
        i18next.t("permissions.keys.error-key-authority", {
          authority: i18next.t("manage-authorities.owner"),
          defaultValue: "The key you entered does not have {{authority}} authority on this account."
        })
      );
      return undefined;
    };
    return apply(sign);
  };

  // Sign with Keychain / MetaMask (adapter routes to correct method)
  const handleSignByKeychain = () =>
    apply((op) => getWebBroadcastAdapter().broadcastWithKeychain!(username, [op], "owner"));

  // Sign with MetaMask (same path as keychain — adapter detects metamask)
  const handleSignByMetaMask = handleSignByKeychain;

  if (isComplete) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <UilCheckCircle className="size-16 text-green-500" />
        <h3 className="text-xl font-semibold">{i18next.t("permissions.add-keys.step4.success")}</h3>
        <p className="text-sm opacity-75 text-center">
          {i18next.t("permissions.add-keys.step4.success-description")}
        </p>
      </div>
    );
  }

  if (phase === "unclear") {
    return (
      <div className="flex flex-col items-center gap-4 py-8 text-center">
        <h3 className="text-xl font-semibold">
          {i18next.t("permissions.add-keys.step4.unclear-title")}
        </h3>
        <p className="text-sm">{i18next.t("permissions.add-keys.step4.unclear-text")}</p>
        <PasswordBox password={masterPassword} />
        <Button
          onClick={() =>
            changeKeys(username, () => {
              setPhase("checking");
              return findOut(0).catch(sayUnclear);
            })
          }
        >
          {i18next.t("permissions.add-keys.step4.check-again")}
        </Button>
      </div>
    );
  }

  const getTotalRevocationCount = () => {
    return Object.values(keysToRevokeByAuthority).reduce((total, keys) => total + keys.length, 0);
  };

  const isBusy = phase !== "form";

  return (
    <>
      {isBusy && (
        <div className="flex flex-col items-center gap-4 py-8 text-center" role="status">
          <UilSpinner className="size-16 animate-spin opacity-50" />
          <h3 className="text-xl font-semibold">
            {i18next.t("permissions.add-keys.step4.applying")}
          </h3>
          <p className="text-sm opacity-75">
            {i18next.t(
              phase === "checking"
                ? "permissions.add-keys.step4.checking"
                : "permissions.add-keys.step4.please-wait"
            )}
          </p>
        </div>
      )}
      {/* Hidden, not gone: what was typed is still there when the key was the wrong one. */}
      <div className={isBusy ? "hidden" : "flex flex-col gap-4"}>
        <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
          <h3 className="font-semibold text-green-900 dark:text-green-100 mb-2">
            {i18next.t(
              replacesPassword
                ? "permissions.new-password.confirm-title"
                : "permissions.add-keys.step4.title"
            )}
          </h3>
          <p className="text-sm text-green-800 dark:text-green-200">
            {i18next.t(
              replacesPassword
                ? "permissions.new-password.confirm-text"
                : "permissions.add-keys.step4.description"
            )}
          </p>
          {replacesPassword && (
            <p className="text-sm text-green-800 dark:text-green-200 mt-2">
              {i18next.t(
                knownKeys && hasAllKeys(keysToRevokeByAuthority, knownKeys)
                  ? "permissions.new-password.all-keys"
                  : "permissions.new-password.ticked-keys"
              )}
            </p>
          )}
        </div>

        {!replacesPassword && (
          <div className="bg-white dark:bg-dark-200 border border-[--border-color] rounded-lg p-4">
            <div className="space-y-3">
              <div>
                <div className="text-xs opacity-50 uppercase mb-1">
                  {i18next.t("permissions.add-keys.step4.adding")}
                </div>
                <div className="text-sm">
                  {i18next.t("permissions.add-keys.step4.new-master-password-keys", {
                    defaultValue: "4 new keys (owner, active, posting, memo) from master password"
                  })}
                </div>
              </div>

              {getTotalRevocationCount() > 0 && (
                <div>
                  <div className="text-xs opacity-50 uppercase mb-1">
                    {i18next.t("permissions.add-keys.step4.revoking")}
                  </div>
                  <div className="text-sm text-red-600 dark:text-red-400">
                    {i18next.t("permissions.add-keys.step4.revoking-count", {
                      count: getTotalRevocationCount()
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!replacesPassword && (
          <div className="text-sm opacity-75">
            {i18next.t("permissions.add-keys.step4.sign-hint", {
              defaultValue:
                "Sign with your CURRENT owner private key or master password, not the new one generated in the previous step."
            })}
          </div>
        )}

        <KeyOrHot
          inProgress={isBusy}
          onKey={handleSignByKey}
          onKc={handleSignByKeychain}
          onMetaMask={handleSignByMetaMask}
          authority="owner"
        />

        <div className="flex justify-start mt-2">
          <Button
            appearance="gray-link"
            icon={<UilArrowLeft />}
            onClick={() => {
              isBack.current = true;
              onBack();
            }}
          >
            {i18next.t("g.back")}
          </Button>
        </div>
      </div>
    </>
  );
}
