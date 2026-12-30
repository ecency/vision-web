import { PrivateKey } from "../../../hive-tx";
import type { Operation } from "../../../hive-tx";
import { isWif, broadcastOperations } from "@/modules/core/hive-tx";
import { useMutation } from "@tanstack/react-query";
import { getOperationAuthority } from "../authority-map";

/**
 * Sign and send one operation with a private key (WIF), or with a master password of 12 words, whose key
 * for the authority of the operation is taken.
 *
 * The keys of an account that was made from a BIP39 phrase are derived another way: derive the key first
 * (`deriveHiveKey` of `@ecency/sdk/wallets`) and pass that.
 */
export function useSignOperationByKey(username: string | undefined) {
  return useMutation({
    mutationKey: ["operations", "sign", username],
    mutationFn: ({
      operation,
      keyOrSeed,
    }: {
      operation: Operation;
      keyOrSeed: string;
    }) => {
      if (!username) {
        throw new Error("[Operations][Sign] – cannot sign op with anon user");
      }

      let privateKey: PrivateKey;
      if (keyOrSeed.split(" ").length === 12) {
        privateKey = PrivateKey.fromLogin(username, keyOrSeed, getOperationAuthority(operation));
      } else if (isWif(keyOrSeed)) {
        privateKey = PrivateKey.fromString(keyOrSeed);
      } else {
        privateKey = PrivateKey.from(keyOrSeed);
      }

      return broadcastOperations(
        [operation],
        privateKey
      );
    },
  });
}
