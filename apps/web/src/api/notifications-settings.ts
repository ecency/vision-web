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
// This browser's push token has to go at the next visit.
const TOKEN_DUE_KEY = "fb-notifications-token-due";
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

export function rememberNotificationsDevice(username: string, token: string) {
  ls.set(lastTokenKey(username), token);
  ls.remove(removedKey(username));
}

const endings = new Map<string, Promise<unknown>>();
const ENDING_WAIT_MS = 5000;

/** An account signed in again is registered after its end is stored, or that would switch it off. */
export async function whenNotificationsEnded(username: string) {
  const ending = endings.get(username);
  if (!ending) return;
  const limit = new Promise((resolve) => setTimeout(resolve, ENDING_WAIT_MS));
  await Promise.race([ending.catch(() => {}), limit]);
}

/**
 * Stops what is sent to this browser's push token for an account that is removed from it. Signed in
 * again, the account starts like a new one: what is stored here is not its own choice.
 */
export async function endNotifications(user: User) {
  const { username } = user;
  const token = getNotificationsDeviceToken(username);
  if (token === pageToken(username)) return;

  ls.set(removedKey(username), true);
  // Signed in again meanwhile, it is registered with what it has now.
  const isRemoved = () => !!ls.get(removedKey(username));
  try {
    const code = await getValidTokenOf(user);
    if (!isRemoved()) return;
    const ending = saveNotificationSetting(code, username, "web", 0, [], token);
    endings.set(username, ending);
    await ending;
  } catch (e) {
    // Nobody can ask for it again: the account is gone here. A new push token ends it as well.
    if (isRemoved()) ls.set(TOKEN_DUE_KEY, true);
    throw e;
  }
}

export const isPushTokenDue = () => !!ls.get(TOKEN_DUE_KEY);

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
      if (token === current && token !== page) rememberNotificationsDevice(username, token);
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
