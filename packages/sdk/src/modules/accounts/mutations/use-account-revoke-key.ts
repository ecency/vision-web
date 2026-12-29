import { PrivateKey, PublicKey } from "../../../hive-tx";
import {
  useMutation,
  useQueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { getAccountFullQueryOptions } from "../queries";
import { buildRevokeKeysOp } from "./build-revoke-keys-op";
import { broadcastOperations } from "@/modules/core/hive-tx";

interface Payload {
  currentKey: PrivateKey;
  /** Keys to revoke. Accepts a single key or an array. */
  revokingKey: PublicKey | PublicKey[];
}

/**
 * Revoke one or more keys from an account on the Hive blockchain.
 *
 * When revoking keys that exist only in active/posting authorities,
 * the owner field is omitted from the operation so active-level
 * signing is sufficient.
 */
type RevokeKeyOptions = Pick<
  UseMutationOptions<unknown, Error, Payload>,
  "onSuccess" | "onError"
>;

export function useAccountRevokeKey(
  username: string | undefined,
  options?: RevokeKeyOptions
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["accounts", "revoke-key", username],
    mutationFn: async ({ currentKey, revokingKey }: Payload) => {
      // The authorities are replaced as a whole, so they are built from a fresh read:
      // a cached account would put back keys that were removed elsewhere since.
      const accountData = username
        ? await queryClient.fetchQuery({ ...getAccountFullQueryOptions(username), staleTime: 0 })
        : undefined;
      if (!accountData) {
        throw new Error(
          "[SDK][Revoke key] – cannot update keys for anon user"
        );
      }

      const revokingKeys = Array.isArray(revokingKey) ? revokingKey : [revokingKey];
      const op = buildRevokeKeysOp(accountData, revokingKeys);

      return broadcastOperations([["account_update", op]], currentKey);
    },
    ...options,
  });
}
