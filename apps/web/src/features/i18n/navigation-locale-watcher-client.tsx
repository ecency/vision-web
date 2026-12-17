"use client";

import useMount from "react-use/lib/useMount";
import * as ls from "@/utils/local-storage";
import { useSearchParams } from "next/navigation";
import { langOptions } from "@/features/i18n/index";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useGlobalStore } from "@/core/global-store";
import useUnmount from "react-use/lib/useUnmount";
import i18next from "i18next";
import { setDayjsLocale } from "@/utils/dayjs";
import { isBootRemountPending, markBootLanguageApplied } from "@/features/i18n/boot-language";

interface Props {
  targetLanguage?: string | null;
}

export function NavigationLocaleWatcherClient({ targetLanguage }: Props) {
  const params = useSearchParams();
  const languageFromList = useMemo(
    () => langOptions.find((item) => item.code.split("-")[0] === params?.get("lang")),
    [params]
  );
  const derivedLanguage = targetLanguage ?? languageFromList?.code;

  const lang = useGlobalStore((state) => state.lang);
  const setLang = useGlobalStore((state) => state.setLang);
  // The store starts at en-US until ClientInit applies the saved language after
  // mount (so hydration matches the server), so capture the saved preference
  // before the effect below overwrites it. Never rendered: no mismatch risk.
  const [originalLang] = useState<string>(
    () => ls.get("lang") || ls.get("current-language") || lang
  );

  const localeChanged = useCallback((lang: string) => void setDayjsLocale(lang), []);

  // Keep this effect declared before useMount: setLang writes current-language
  // synchronously and useMount then overwrites it with the original language,
  // which is what the unmount restore below reads.
  useEffect(() => {
    if (derivedLanguage && lang !== derivedLanguage) {
      // setLang is the ordered pipeline: it loads the i18n resources and the
      // dayjs table, switches i18next and only then publishes the state. A
      // separate direct changeLanguage() here would re-render with a
      // half-switched locale (#1669 review). ClientInit skips its boot switch
      // on /faq?lang=, so this IS the boot switch there: mark it so the page
      // (Navbar included) re-mounts once in the new language.
      void Promise.resolve(setLang(derivedLanguage)).then((applied) => {
        if (applied !== false) markBootLanguageApplied(derivedLanguage);
      });
    }
  }, [derivedLanguage, lang, setLang]);

  useMount(() => {
    if (derivedLanguage && lang !== derivedLanguage) {
      ls.set("current-language", originalLang);
    }

    i18next.on("languageChanged", localeChanged);
  });

  useUnmount(() => {
    // The one-time boot re-mount (LanguageScope) is not leaving the page:
    // restoring here would switch back to the original language, the re-mounted
    // watcher would re-apply ?lang= and that setLang would overwrite the saved
    // original in current-language (PR #2249 review). Keep it for the real exit.
    const currentLang = ls.get("current-language");
    if (currentLang && !isBootRemountPending()) {
      setLang(currentLang);
    }
    i18next.off("languageChanged", localeChanged);
  });

  return <></>;
}
