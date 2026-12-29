import { CONFIG, getBoundFetch } from "@/modules/core";
import { PrivateKey, type Authority } from "../../../hive-tx";
import {
  useMutation,
  useQuery,
  type UseMutationOptions,
} from "@tanstack/react-query";
import hs from "hivesigner";
import { getAccountFullQueryOptions } from "../queries";
import type { AuthContextV2 } from "@/modules/core/types";
import { broadcastOperations } from "@/modules/core/hive-tx";
import { PENDING_EXTERNAL_SIGNATURE, isPendingExternalSignature } from "@/modules/core/pending-external-signature";

type SignType = "key" | "keychain" | "hivesigner" | "ecency";

interface CommonPayload {
  accountName: string;
  type: SignType;
  key?: PrivateKey;
  email?: string;
}

type UpdateRecoveryOptions = Pick<
  UseMutationOptions<unknown, Error, CommonPayload>,
  "onSuccess" | "onError"
> & {
  hsCallbackUrl?: string;
};

const publicKeysOf = (authority: Authority) => authority.key_auths.map(([key]) => key);

export function useAccountUpdateRecovery(
  username: string | undefined,
  code: string | undefined,
  options: UpdateRecoveryOptions,
  auth?: AuthContextV2
) {
  const { data } = useQuery(getAccountFullQueryOptions(username));

  return useMutation({
    mutationKey: ["accounts", "recovery", data?.name],
    mutationFn: async ({ accountName, type, key, email }: CommonPayload) => {
      if (!data) {
        throw new Error(
          "[SDK][Accounts] – cannot change recovery for anonymous user"
        );
      }

      const operationBody = {
        account_to_recover: data.name,
        new_recovery_account: accountName,
        extensions: [] as [],
      };

      if (type === "ecency") {
        if (!code) {
          throw new Error("[SDK][Accounts] – missing access token");
        }
        const fetchApi = getBoundFetch();

        const response = await fetchApi(CONFIG.privateApiHost + "/private-api/recoveries-add", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            code,
            email,
            public_keys: {
              owner: publicKeysOf(data.owner),
              active: publicKeysOf(data.active),
              posting: publicKeysOf(data.posting),
              memo: data.memo_key,
            },
          }),
        });

        // Raw fetch resolves on 4xx/5xx, so guard explicitly — otherwise the
        // caller's onSuccess shows a "recovery updated" toast on a failed request.
        // (The missing Content-Type header also made the backend skip JSON parsing.)
        if (!response.ok) {
          throw new Error(`[SDK][Accounts] Failed to add recovery: ${response.status}`);
        }

        return response;
      } else if (type === "key" && key) {
        return broadcastOperations(
          [["change_recovery_account", operationBody]],
          key
        );
      } else if (type === "keychain") {
        if (!auth?.adapter?.broadcastWithKeychain) {
          throw new Error("[SDK][Accounts] – missing keychain broadcaster");
        }
        return auth.adapter.broadcastWithKeychain(data.name, [["change_recovery_account", operationBody]], "owner");
      } else {
        if (!options.hsCallbackUrl && process.env.NODE_ENV === "development") {
          console.warn("[SDK][Accounts] hsCallbackUrl not provided for HiveSigner update-recovery; user will not be redirected after signing.");
        }
        // Only opens HiveSigner's signing page; nothing is signed yet (#2126).
        hs.sendOperation(
          ["change_recovery_account", operationBody],
          options.hsCallbackUrl ? { callback: options.hsCallbackUrl } : {},
          () => {}
        );
        return PENDING_EXTERNAL_SIGNATURE;
      }
    },
    onError: options.onError,
    onSuccess: (resp, payload, ...rest) => {
      // HiveSigner's page is open, nothing is signed: not a success yet.
      if (isPendingExternalSignature(resp)) {
        return;
      }
      // Every argument React Query passes, and the callback's result (it may
      // be a promise React Query waits for).
      return (options.onSuccess as
        | ((data: unknown, variables: CommonPayload, ...rest: unknown[]) => unknown)
        | undefined)?.(resp, payload, ...rest);
    },
  });
}
