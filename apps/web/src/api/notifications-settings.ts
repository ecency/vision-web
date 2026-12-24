import type { User } from "@/entities";
import { getAccessToken, getValidTokenOf } from "@/utils";
import * as ls from "@/utils/local-storage";
import {
  ApiNotificationSetting,
  getNotificationSetting,
  getNotificationsSettingsQueryOptions,
  saveNotificationSetting
} from "@ecency/sdk";
import { queryOptions } from "@tanstack/react-query";

/** This browser's push token. */
export const PUSH_TOKEN_KEY = "fb-notifications-token";

export interface NotificationsSettings extends ApiNotificationSetting {
  /** The device record these were read from, null when the account has none. */
  deviceToken: string | null;
}

const pageToken = (username: string) => `${username}-web`;
// The record this browser last used for the account: it outlives a push token
// that was replaced or ended by a logout.
const lastTokenKey = (username: string) => `notifications-device:${username}`;
// The removed accounts whose end is not stored yet. If it stays so, this browser's push token goes
// at the next visit, and their messages with it.
const TOKEN_DUE_KEY = "fb-notifications-token-due";
const accountsDue = (): string[] => ls.get(TOKEN_DUE_KEY) ?? [];
function setDue(username: string, isDue: boolean) {
  const others = accountsDue().filter((name) => name !== username);
  if (isDue || others.length) ls.set(TOKEN_DUE_KEY, isDue ? [...others, username] : others);
  else ls.remove(TOKEN_DUE_KEY);
}
const removedKey = (username: string) => `notifications-removed:${username}`;

/**
 * The device record of an account in this browser, for reads and saves alike:
 * its push token, or the account's own page record without one.
 */
export function getNotificationsDeviceToken(username: string): string {
  const stored = ls.get(PUSH_TOKEN_KEY);
  // Older visits also stored page records here, maybe another account's.
  const isPushToken = typeof stored === "string" && !!stored && !/^[a-z0-9.-]+-web$/.test(stored);
  return isPushToken ? stored : pageToken(username);
}

/** The mark of the account's last removal from this browser: every one has its own. */
export const notificationsRemovalOf = (username: string): unknown => ls.get(removedKey(username));

/**
 * The account is served with this token. `removal` is the mark from before the request for that:
 * a removal since then is not undone by an answer that was on its way.
 */
export function rememberNotificationsDevice(username: string, token: string, removal: unknown) {
  if (notificationsRemovalOf(username) !== removal) return;
  ls.set(lastTokenKey(username), token);
  ls.remove(removedKey(username));
}

// The accounts this page is ending now, and the request of each one's end.
const ending = new Set<string>();
const endings = new Map<string, Promise<unknown>>();
const ENDING_WAIT_MS = 5000;

/** An account signed in again is registered after its end is stored, or that would switch it off. */
export async function whenNotificationsEnded(username: string) {
  const request = endings.get(username);
  if (!request) return;
  const limit = new Promise((resolve) => setTimeout(resolve, ENDING_WAIT_MS));
  await Promise.race([request.catch(() => {}), limit]);
}

/**
 * Stops what is sent to this browser's push token for an account that is removed from it. Signed in
 * again, the account starts like a new one: what is stored here is not its own choice.
 */
export async function endNotifications(user: User) {
  const { username } = user;
  const token = getNotificationsDeviceToken(username);
  if (token === pageToken(username)) return;

  ls.set(removedKey(username), Date.now());
  // Now, not after a failure: nobody can ask for it again, and the page may be closed meanwhile.
  setDue(username, true);
  ending.add(username);
  // Signed in again meanwhile, it is registered with what it has now.
  const isRemoved = () => !!ls.get(removedKey(username));
  try {
    const code = await getValidTokenOf(user);
    if (isRemoved()) {
      const request = saveNotificationSetting(code, username, "web", 0, [], token);
      endings.set(username, request);
      await request;
    }
    setDue(username, false);
  } catch (e) {
    if (!isRemoved()) setDue(username, false);
    throw e;
  } finally {
    ending.delete(username);
  }
}

export const isPushTokenDue = () => accountsDue().some((name) => !ending.has(name));

/** The push token is gone, and with it every account's record of it. */
export function forgetStoredPushToken() {
  ls.remove(PUSH_TOKEN_KEY);
  ls.remove(TOKEN_DUE_KEY);
}

async function readSettings(username: string, code: string): Promise<NotificationsSettings> {
  const current = getNotificationsDeviceToken(username);
  const page = pageToken(username);
  // Without a push token the last record goes before the page's: a choice made
  // under a token that is gone is newer than what the page record holds.
  const candidates = new Set([
    ...(current === page ? [] : [current]),
    ls.get(lastTokenKey(username)),
    page
  ]);

  for (const token of candidates) {
    if (!token || ls.get(removedKey(username))) continue;
    try {
      const settings = await getNotificationSetting(code, username, token);
      if (!settings) throw new Error("Empty notification settings");
      // Removed while this was read, it stays so.
      if (token === current && token !== page) {
        rememberNotificationsDevice(username, token, null);
      }
      return { ...settings, deviceToken: token };
    } catch (e) {
      // Only "no such record" moves on to the next one. Any other failure says
      // nothing about what the account chose.
      if ((e as { status?: number }).status !== 404) throw e;
    }
  }

  return { status: 0, system: "web", allows_notify: 0, notify_types: [], deviceToken: null };
}

/**
 * The account's settings in this browser. Unlike the SDK's options these have no
 * initial data: until the server has answered there are no settings, and nothing
 * may be saved from a guess.
 */
export function getWebNotificationsSettingsQueryOptions(username: string | undefined) {
  const code = getAccessToken(username ?? "");

  return queryOptions<NotificationsSettings>({
    queryKey: getNotificationsSettingsQueryOptions(username, code).queryKey,
    queryFn: () => {
      if (!username || !code) throw new Error("No account to read notification settings for");
      return readSettings(username, code);
    },
    enabled: !!username && !!code,
    refetchOnMount: false
  });
}
