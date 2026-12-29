import { Button, FormControl } from "@/features/ui";
import { SignupWalletLabeledField } from "./signup-wallet-labeled-field";
import { useEffect, useId, useMemo, useState } from "react";
import { useDebounce } from "react-use";
import i18next from "i18next";
import { useQuery } from "@tanstack/react-query";
import { checkUsernameWalletsPendingQueryOptions, getAccountsQueryOptions } from "@ecency/sdk";
import { getUsernameError } from "@/utils";

interface Props {
  initialUsername: string;
  onAvailableUsername: (value: string) => void;
}

export function SignupWalletChooseUsername({ initialUsername, onAvailableUsername }: Props) {
  const [usernameInput, setUsernameInput] = useState(initialUsername);
  const [username, setUsername] = useState("");
  const [hasTouched, setHasTouched] = useState(false);
  const normalizedUsername = username.toLowerCase();
  const usernameRuleError = getUsernameError(normalizedUsername);

  const {
    data: foundAccounts,
    isSuccess,
    isError,
    isPending,
    refetch
  } = useQuery({
    ...getAccountsQueryOptions([normalizedUsername]),
    enabled: !usernameRuleError
  });
  // Somebody else's signup for the name, which is not on the chain yet. When that can not be found out
  // the name passes: the signup itself is refused then.
  const { data: pendingSignup, isPending: isSignupPending } = useQuery({
    ...checkUsernameWalletsPendingQueryOptions(normalizedUsername, undefined),
    enabled: !usernameRuleError,
    retry: false,
    staleTime: 0
  });

  const statusId = useId();
  // Also without a connection. Not for a name that is never asked for.
  const isChecking = (isPending || isSignupPending) && !usernameRuleError;

  const existingAccount = useMemo(() => foundAccounts?.[0], [foundAccounts]);
  // The box keeps what was typed and shows it in lower case; the name itself is lowered here.
  // Lowering it in the box made it differ from what an input method or extension holds, and
  // the two rewrote the field in a loop.
  const loweredInput = usernameInput.toLowerCase();

  const usernameError = useMemo(() => {
    // Also for the name that the visitor came back with.
    if (existingAccount || pendingSignup?.exist) {
      return i18next.t("sign-up.username-in-use");
    }

    // The first letters of a name are on their way here still.
    if (!hasTouched || (!username && loweredInput)) {
      return;
    }

    // Single source of truth for chain-validity + exchange/uid policy. Keeps this
    // step from drifting from the other signup flows (see getUsernameError).
    return usernameRuleError ?? undefined;
  }, [existingAccount, usernameRuleError, hasTouched, pendingSignup, username, loweredInput]);
  const canCreateAccount = useMemo(
    () => !usernameError && username && isSuccess && !isChecking,
    [usernameError, username, isSuccess, isChecking]
  );

  // Keyed on the lowered name, so a change of case alone does not restart the wait.
  useDebounce(() => setUsername(loweredInput), 500, [loweredInput]);

  useEffect(() => {
    if (canCreateAccount) {
      onAvailableUsername(username);
    } else {
      onAvailableUsername("");
    }
  }, [canCreateAccount, onAvailableUsername, username]);

  return (
    <div className="py-4">
      <FormControl
        aria-invalid={!!usernameError}
        aria-describedby={statusId}
        type="text"
        placeholder="Set your Hive username"
        className="lowercase placeholder:normal-case"
        autoCapitalize="none"
        autoCorrect="off"
        value={usernameInput}
        onChange={(e) => {
          setUsernameInput(e.target.value);
          setHasTouched(true);
        }}
        onBlur={() => setHasTouched(true)}
      />

      <div id={statusId} role="status">
        {usernameError && !isChecking && (
          <div className="text-sm px-4 text-red animate-fade-in-up">{usernameError}</div>
        )}
        {canCreateAccount && (
          <div className="text-sm px-4 text-green animate-fade-in-up">
            {i18next.t("signup-wallets.intro.available")}
          </div>
        )}
        {isChecking && (
          <div className="text-sm px-4 text-gray-400 dark:text-gray-600 animate-fade-in-up">
            {i18next.t("signup-wallets.intro.checking")}
          </div>
        )}
        {isError && !usernameRuleError && !usernameError && (
          <div className="text-sm px-4 text-red animate-fade-in-up">
            {i18next.t("signup-wallets.intro.check-failed")}
          </div>
        )}
      </div>
      {isError && !usernameRuleError && !usernameError && (
        <Button size="sm" appearance="link" onClick={() => refetch()}>
          {i18next.t("g.try-again")}
        </Button>
      )}
    </div>
  );
}
