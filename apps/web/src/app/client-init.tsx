"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useGlobalStore } from "@/core/global-store";
import { useQuery } from "@tanstack/react-query";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { initI18next, detectBrowserLang, getStoredLang, langOptions } from "@/features/i18n";
import { markBootLanguageApplied } from "@/features/i18n/boot-language";
import * as ls from "@/utils/local-storage";
import { restoreActiveUser } from "@/utils/active-user-cookie";
import Cookies from "js-cookie";
import { ConfigManager } from "@ecency/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useMount } from "react-use";
import { installConsoleRecorder } from "@/utils/console-msg";
import { setProxyBase } from "@ecency/render-helper";
import { ALLOWED_IMAGE_SERVERS } from "@/defaults";
// Side-effect import: attaches a global beforeinstallprompt listener as early
// as possible in client bootstrap so the event is captured even if the user
// lands on a page without an install CTA and navigates elsewhere later.
import "@/features/pwa-install";

export function ClientInit() {
  const { activeUser } = useActiveAccount();
  const setActiveUser = useGlobalStore((state) => state.setActiveUser);
  const initKeychain = useGlobalStore((state) => state.initKeychain);
  const loadUsers = useGlobalStore((state) => state.loadUsers);
  const setCurrency = useGlobalStore((state) => state.setCurrency);
  const refreshCurrencyRate = useGlobalStore((state) => state.refreshCurrencyRate);
  const currency = useGlobalStore((state) => state.currency);
  const setLang = useGlobalStore((state) => state.setLang);

  const queryClient = useQueryClient();

  // Prefetch account data for active user
  useQuery(getAccountFullQueryOptions(activeUser?.username));

  useMount(() => {
    installConsoleRecorder();

    ConfigManager.setQueryClient(queryClient as any);

    initKeychain();
    // Initialize i18n, then apply the visitor's language: their saved
    // preference, or on a first visit (none saved) the browser's. This runs
    // post-mount, so the initial render still matches the server's en-US
    // output — no hydration mismatch (React #418 → $RS parentNode crash,
    // ECENCY-NEXT-1FPX). The language persists via setLang and is overridable
    // from settings. A ?lang= URL override is NavigationLocaleWatcher's job,
    // and that watcher is mounted only on /faq: everywhere else ?lang= is
    // ignored and the saved/detected language still applies.
    initI18next().then(() => {
      const urlLang = new URLSearchParams(window.location.search).get("lang");
      if (
        window.location.pathname.startsWith("/faq") &&
        urlLang &&
        langOptions.some((o) => o.code.split("-")[0] === urlLang)
      ) {
        return;
      }
      // Re-mount once only if THIS call applied: a newer manual switch that
      // superseded it has already rendered its own language.
      const apply = (lang: string) =>
        setLang(lang).then((applied) => {
          if (applied) markBootLanguageApplied(lang);
        });
      const savedLang = getStoredLang();
      if (savedLang) {
        if (savedLang !== "en-US") apply(savedLang);
        return;
      }
      if (!(ls.get("lang") || ls.get("current-language"))) {
        const detected = detectBrowserLang();
        if (detected && detected !== "en-US") apply(detected);
      }
    });
    loadUsers();

    restoreActiveUser(ls.get("active_user") ?? Cookies.get("active_user"), setActiveUser);

    // Apply stored image proxy preference (validated against whitelist)
    const storedImageProxy = ls.get("image_proxy");
    if (storedImageProxy && ALLOWED_IMAGE_SERVERS.includes(storedImageProxy)) {
      setProxyBase(storedImageProxy);
    }

    // Ensure currency is loaded from localStorage on client-side
    // This is needed because during SSR, localStorage returns null
    const storedCurrency = ls.get("currency");
    if (storedCurrency && typeof storedCurrency === "string" && storedCurrency !== currency) {
      // Update currency from localStorage if it differs from SSR default
      setCurrency(storedCurrency).catch(() => {});
    } else {
      refreshCurrencyRate();
    }
  });

  return <></>;
}
