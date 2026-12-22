import { PrivateKey } from "../../../hive-tx";
import {
  useMutation,
  useQueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { getAccountFullQueryOptions } from "../queries";
import { FullAccount } from "../types";
import hs from "hivesigner";
import type { AuthContextV2 } from "@/modules/core/types";
import { broadcastOperations } from "@/modules/core/hive-tx";
import { PENDING_EXTERNAL_SIGNATURE, isPendingExternalSignature } from "@/modules/core/pending-external-signature";

type SignType = "key" | "keychain" | "hivesigner";

interface CommonPayload {
  accountName: string;
  type: SignType;
  key?: PrivateKey;
}

type RevokePostingOptions = Pick<
  UseMutationOptions<unknown, Error, CommonPayload>,
  "onSuccess" | "onError"
> & {
  hsCallbackUrl?: string;
};

export function useAccountRevokePosting(
  username: string | undefined,
  options: RevokePostingOptions,
  auth?: AuthContextV2
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["accounts", "revoke-posting", username],
    mutationFn: async ({ accountName, type, key }: CommonPayload) => {
      // account_update replaces the whole posting authority and the memo key,
      // so it is built from a fresh read: a cached account would put back keys
      // changed elsewhere since the page loaded.
      const data = username
        ? await queryClient.fetchQuery({ ...getAccountFullQueryOptions(username), staleTime: 0 })
        : undefined;
      if (!data) {
        throw new Error(
          "[SDK][Accounts] – cannot revoke posting for anonymous user"
        );
      }

      const posting = JSON.parse(JSON.stringify(data.posting)) as FullAccount["posting"];

      posting.account_auths = posting.account_auths.filter(
        ([account]) => account !== accountName
      );

      const operationBody = {
        account: data.name,
        posting,
        memo_key: data.memo_key,
        json_metadata: data.json_metadata,
      };

      if (type === "key" && key) {
        return broadcastOperations([["account_update", operationBody]], key);
      } else if (type === "keychain") {
        if (!auth?.adapter?.broadcastWithKeychain) {
          throw new Error("[SDK][Accounts] – missing keychain broadcaster");
        }
        return auth.adapter.broadcastWithKeychain(
          data.name,
          [["account_update", operationBody]],
          "active"
        );
      } else {
        if (!options.hsCallbackUrl && process.env.NODE_ENV === "development") {
          console.warn("[SDK][Accounts] hsCallbackUrl not provided for HiveSigner revoke-posting; user will not be redirected after signing.");
        }
        // Only opens HiveSigner's signing page; nothing is signed yet (#2126).
        hs.sendOperation(
          ["account_update", operationBody],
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
      const result = (options.onSuccess as
        | ((data: unknown, variables: CommonPayload, ...rest: unknown[]) => unknown)
        | undefined)?.(resp, payload, ...rest);
      queryClient.setQueryData<FullAccount>(
        getAccountFullQueryOptions(username).queryKey,
        (data) =>
          ({
            ...data,
            posting: {
              ...data?.posting,
              account_auths:
                data?.posting?.account_auths?.filter(
                  ([account]) => account !== payload.accountName
                ) ?? [],
            },
          }) as FullAccount
      );
      return result;
    },
  });
}
