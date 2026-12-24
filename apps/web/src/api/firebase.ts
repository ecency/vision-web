import { deleteToken, getMessaging, getToken, MessagePayload, Messaging, onMessage } from "@firebase/messaging";
import { FirebaseApp, initializeApp } from "@firebase/app";
import { buildPushNotificationUrl } from "./push-notification-link";
import { info } from "@/features/shared/feedback/feedback-events";
import { claimNotice } from "@/utils/claim-notice";
import { openInNewTab } from "@/utils/open-in-new-tab";

let app: FirebaseApp;
export let FCM: Messaging;

export function initFirebase(initMessaging = true) {
  if (typeof window === "undefined") {
    return;
  }

  app = initializeApp({
    apiKey: "AIzaSyDKF-JWDMmUs5ozjK7ZdgG4beHRsAMd2Yw",
    authDomain: "esteem-ded08.firebaseapp.com",
    databaseURL: "https://esteem-ded08.firebaseio.com",
    projectId: "esteem-ded08",
    storageBucket: "esteem-ded08.appspot.com",
    messagingSenderId: "211285790917",
    appId: "1:211285790917:web:c259d25ed1834c683760ac",
    measurementId: "G-TYQD1N3NR3"
  });
  if (initMessaging) {
    FCM = getMessaging(app);
  }
}

export const handleMessage = (payload: MessagePayload) => {
  const notificationTitle = payload.notification?.title || "Ecency";

  // Same payload and same routing table as the background service worker;
  // see api/push-notification-link.
  const url = buildPushNotificationUrl(payload.data);

  let notification: Notification;
  try {
    notification = new Notification(notificationTitle, {
      body: payload.notification?.body,
      icon: payload.notification?.image
    });
  } catch {
    // Chrome on Android lets only a service worker open one.
    info(payload.notification?.body ?? notificationTitle, url);
    return;
  }

  notification.onclick = () => openInNewTab(url);
};

export const getFcmToken = () =>
  getToken(FCM, {
    vapidKey:
      "BA3SrGKAKMU_6PXOFwD9EQ1wIPzyYt90Q9ByWb3CkazBe8Isg7xr9Cgy0ka6SctHDW0VZLShTV_UDYNxewzWDjk"
  });

/** Ends this browser's token, so nothing sent to it arrives any more. */
export const deleteFcmToken = () => deleteToken(FCM);

/** The callback also hears whether this tab is the one that shows the notice. */
export const listenFCM = (callback: (p: MessagePayload, isShown: boolean) => void) => {
  onMessage(FCM, async (p) => {
    const isShown = await claimNotice(p.data?.id ?? p.messageId);
    if (isShown) {
      handleMessage(p);
    }
    callback(p, isShown);
  });
};
