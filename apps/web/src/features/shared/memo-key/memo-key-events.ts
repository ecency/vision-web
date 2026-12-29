import type { PrivateKey } from "@ecency/sdk";

/**
 * Imperative API for the memo key dialog.
 *
 * Used by the memo crypto helper to prompt the user for their memo private key
 * when encrypting or decrypting memos.
 *
 * Pattern follows the auth-upgrade system (CustomEvent-based imperative UI).
 */

// Safety net: if no MemoKeyDialog is mounted to handle the request, or the
// user simply walks away, resolve with `false` instead of leaving the
// returned Promise pending forever.
const MEMO_KEY_REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

let pendingResolve: ((key: string | false) => void) | null = null;
let pendingRequestTimeout: ReturnType<typeof setTimeout> | null = null;
let tempMemoKey: { username: string; key: string } | null = null;
let tempKeyTimeout: ReturnType<typeof setTimeout> | null = null;

function clearPendingRequest() {
  if (pendingRequestTimeout) {
    clearTimeout(pendingRequestTimeout);
    pendingRequestTimeout = null;
  }
  pendingResolve = null;
}

/**
 * Show the memo key dialog and wait for user input.
 * Returns the memo private key (WIF) or false if the user cancels or the
 * dialog never resolves within MEMO_KEY_REQUEST_TIMEOUT_MS.
 *
 * The dialog stays open for another try as long as `accepts` refuses the key: any
 * text gives a key, so a typo would only show after it was used.
 */
export function requestMemoKey(
  purpose: "encrypt" | "decrypt",
  accepts: (key: PrivateKey) => boolean
): Promise<string | false> {
  if (pendingResolve) {
    pendingResolve(false);
  }
  clearPendingRequest();

  return new Promise((resolve) => {
    pendingResolve = resolve;
    pendingRequestTimeout = setTimeout(() => {
      if (pendingResolve === resolve) {
        clearPendingRequest();
        resolve(false);
      }
    }, MEMO_KEY_REQUEST_TIMEOUT_MS);
    window.dispatchEvent(
      new CustomEvent("ecency-memo-key", {
        detail: { purpose, accepts }
      })
    );
  });
}

/**
 * Called by the dialog when the user provides a key or cancels.
 */
export function resolveMemoKey(key: string | false) {
  const resolve = pendingResolve;
  clearPendingRequest();
  resolve?.(key);
}

/**
 * Keep a key that worked for a minute, for the account it was entered for.
 */
export function setTempMemoKey(username: string, key: string) {
  clearTempMemoKey();
  tempMemoKey = { username, key };
  tempKeyTimeout = setTimeout(clearTempMemoKey, 60_000);
}

/**
 * Retrieve the cached memo key of an account (non-destructive read).
 */
export function getTempMemoKey(username: string): string | null {
  return tempMemoKey?.username === username ? tempMemoKey.key : null;
}

/**
 * Clear the cached memo key.
 */
export function clearTempMemoKey() {
  tempMemoKey = null;
  if (tempKeyTimeout) {
    clearTimeout(tempKeyTimeout);
    tempKeyTimeout = null;
  }
}
