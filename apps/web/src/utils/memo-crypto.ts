import type { KeyChainImpl } from "@/types";
import { Memo, PrivateKey, callRPC } from "@ecency/sdk";
import { getPreferredExtensionId, resolveKeychainInstance } from "@/utils/hive-extensions";
import { requestMemoKey, getTempMemoKey, setTempMemoKey } from "@/features/shared/memo-key";

/** The extension that does the memos of an account, or null when it has none that can: Peak Vault has no such request. */
function memoExtension(loginType: string | null | undefined, username: string): KeyChainImpl | null {
  return loginType === "keychain" && getPreferredExtensionId(username) !== "peakvault"
    ? resolveKeychainInstance(username)
    : null;
}

/** The memo key of the user: the one that worked a moment ago, or else what they enter. */
async function readMemoKey(
  username: string,
  purpose: "encrypt" | "decrypt",
  accepts: (key: PrivateKey) => boolean
): Promise<PrivateKey> {
  const held = getTempMemoKey(username);
  if (held) {
    const key = PrivateKey.fromString(held);
    if (accepts(key)) return key;
  }

  const entered = await requestMemoKey(purpose, accepts);
  if (!entered) {
    throw new Error("Memo key not provided");
  }
  // Checked here again: it may have been entered for the request before.
  const key = PrivateKey.fromString(entered);
  if (!accepts(key)) {
    throw new Error("Memo key does not fit");
  }
  setTempMemoKey(username, entered);
  return key;
}

/**
 * Encrypt a memo using the appropriate method for the user's auth type.
 *
 * - Keychain: uses Keychain's requestEncodeMessage API (no key needed from user)
 * - All others: prompts for memo key via dialog, then encrypts with the SDK's
 *   hive-tx `Memo`/`PrivateKey` primitives (no dhive client anymore — the
 *   recipient's memo key is resolved through the SDK's own RPC layer)
 *
 * @param loginType The user's auth method ("keychain", "hivesigner", "key", "hiveauth")
 * @param username The sender's username
 * @param toAccount The recipient's username
 * @param memo The plaintext memo (without # prefix)
 * @returns The encrypted memo string
 */
export async function encryptMemo(
  loginType: string | null | undefined,
  username: string,
  toAccount: string,
  memo: string
): Promise<string> {
  const extension = memoExtension(loginType, username);
  if (extension) {
    return keychainEncode(extension, username, toAccount, memo);
  }

  // The public memo keys of both via the SDK's RPC layer: the one of the recipient to encrypt
  // with, and the one of the sender, who could not read the memo again with another key.
  const accounts = (await callRPC("condenser_api.get_accounts", [
    [username, toAccount],
  ])) as { name: string; memo_key: string }[];
  const [sender, recipient] = [username, toAccount].map((name) =>
    accounts?.find((account) => account.name === name)
  );
  if (!sender || !recipient) {
    throw new Error("Account not found");
  }

  const memoKey = await readMemoKey(
    username,
    "encrypt",
    (key) => key.createPublic().toString() === sender.memo_key
  );

  // Memo.encode only encrypts when the message starts with "#", which is why
  // the prefix is added here.
  return Memo.encode(memoKey, recipient.memo_key, `#${memo}`);
}

/**
 * Decrypt a memo using the appropriate method for the user's auth type.
 *
 * - Keychain: uses Keychain's requestVerifyKey API
 * - All others: prompts for memo key via dialog, then decrypts with the SDK's
 *   hive-tx `Memo`/`PrivateKey` primitives. HiveSigner has no memo key of a user.
 *
 * @param loginType The user's auth method
 * @param username The user's username
 * @param encryptedMemo The encrypted memo string (starts with #)
 * @returns The decrypted plaintext
 */
export async function decryptMemo(
  loginType: string | null | undefined,
  username: string,
  encryptedMemo: string
): Promise<string> {
  const extension = memoExtension(loginType, username);
  if (extension) {
    return keychainDecode(extension, username, encryptedMemo);
  }

  // Whether the key fits says the memo itself, not the account: an old memo needs
  // the memo key that the account had then.
  let decoded = "";
  await readMemoKey(username, "decrypt", (key) => {
    try {
      decoded = Memo.decode(key, encryptedMemo);
      return true;
    } catch {
      return false;
    }
  });

  // hive-tx's Memo.decode re-prefixes the decrypted result with "#"
  // (`return '#' + readVString()`). Strip it here so all decryptMemo paths
  // (extension / key) return clean plaintext, and the UI can render it verbatim
  // without an extra "#".
  return decoded.startsWith("#") ? decoded.slice(1) : decoded;
}

function keychainEncode(
  keychain: KeyChainImpl,
  username: string,
  toAccount: string,
  memo: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    keychain.requestEncodeMessage(
      username,
      toAccount,
      `#${memo}`,
      "Memo",
      (resp) => {
        if (!resp.success) {
          reject(new Error("Keychain memo encryption cancelled"));
          return;
        }
        resolve(resp.result);
      }
    );
  });
}

function keychainDecode(
  keychain: KeyChainImpl,
  username: string,
  encryptedMemo: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    keychain.requestVerifyKey(
      username,
      encryptedMemo,
      "Memo",
      (resp) => {
        if (!resp.success) {
          reject(new Error("Keychain memo decryption cancelled"));
          return;
        }
        resolve(resp.result);
      }
    );
  });
}
