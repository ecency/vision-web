import { langOptions } from "@/features/i18n";
import { NavigationLocaleWatcherClient } from "@/features/i18n/navigation-locale-watcher-client";

interface Props {
  searchParams: Record<string, string | undefined>;
}

export async function NavigationLocaleWatcher({ searchParams }: Props) {
  const languageFromList = langOptions.find(
    (item) => item.code.split("-")[0] === searchParams["lang"]
  );
  const nextLanguage = languageFromList?.code;

  // Never call i18next.changeLanguage() here: on the server that mutates the
  // process-wide instance, so every later SSR render (any page, any visitor)
  // would come out in this language while the client always hydrates en-US,
  // re-creating the React #418 mismatch (ECENCY-NEXT-1FPX). Server output that
  // should honour ?lang= passes `lng` per call instead (see the FAQ page); the
  // client switches after mount via setLang.

  return <NavigationLocaleWatcherClient targetLanguage={nextLanguage} />;
}
