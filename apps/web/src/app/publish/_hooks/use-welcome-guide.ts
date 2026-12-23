"use client";

import { useSynchronizedLocalStorage } from "@/utils/use-synchronized-local-storage";
import { PREFIX } from "@/utils/local-storage";

/** Whether the welcome guide of the composer is open, which it is until it was passed once. */
export const useWelcomeGuide = () =>
  useSynchronizedLocalStorage<boolean>(PREFIX + "_pub_onboarding_passed", true);
