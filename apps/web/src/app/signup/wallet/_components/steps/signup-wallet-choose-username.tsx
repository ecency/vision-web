import { FormControl } from "@/features/ui";
import { SignupWalletLabeledField } from "./signup-wallet-labeled-field";
import { useEffect, useMemo, useState } from "react";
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
    // Not for a name that is never asked for.
    isLoading
  } = useQuery({
    ...getAccountsQueryOptions([normalizedUsername]),
    enabled: !usernameRuleError
  });
  const { data } = useQuery(checkUsernameWalletsPendingQueryOptions(normalizedUsername, undefined));

  const existingAccount = useMemo(() => foundAccounts?.[0], [foundAccounts]);
  // The box keeps what was typed and shows it in lower case; the name itself is lowered here.
  // Lowering it in the box made it differ from what an input method or extension holds, and
  // the two rewrote the field in a loop.
  const loweredInput = usernameInput.toLowerCase();

  const usernameError = useMemo(() => {
    // The first letters of a name are on their way here still.
    if (!hasTouched || (!username && loweredInput)) {
      return;
    }

    if (existingAccount || (data as any)?.exist === true) {
      return i18next.t("sign-up.username-in-use");
    }

    // Single source of truth for chain-validity + exchange/uid policy. Keeps this
    // step from drifting from the other signup flows (see getUsernameError).
    return usernameRuleError ?? undefined;
  }, [existingAccount, usernameRuleError, hasTouched, data, username, loweredInput]);
  const canCreateAccount = useMemo(
    () => !usernameError && username && isSuccess,
    [usernameError, username, isSuccess]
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

      {usernameError && !isLoading && (
        <div className="text-sm px-4 text-red animate-fade-in-up">{usernameError}</div>
      )}
      {canCreateAccount && (
        <div className="text-sm px-4 text-green animate-fade-in-up">
          {i18next.t("signup-wallets.intro.available")}
        </div>
      )}
      {isLoading && (
        <div className="text-sm px-4 text-gray-400 dark:text-gray-600 animate-fade-in-up">
          {i18next.t("signup-wallets.intro.checking")}
        </div>
      )}
    </div>
  );
}
