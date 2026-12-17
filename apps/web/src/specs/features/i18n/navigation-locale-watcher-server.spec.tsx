import { describe, it, expect, vi } from "vitest";
import i18next from "i18next";

vi.mock("@/features/i18n/navigation-locale-watcher-client", () => ({
  NavigationLocaleWatcherClient: () => null
}));

import { NavigationLocaleWatcher } from "@/features/i18n/navigation-locale-watcher";

/*
  PR #2249 review: changing the shared server i18next instance for one
  /faq?lang= request leaked that language into every later SSR render, while
  the client hydrates en-US: React #418 again (ECENCY-NEXT-1FPX).
*/
describe("NavigationLocaleWatcher (server)", () => {
  it("passes ?lang to the client without changing the shared i18next instance", async () => {
    const changeLanguage = vi.spyOn(i18next, "changeLanguage");
    const el: any = await NavigationLocaleWatcher({ searchParams: { lang: "es" } });
    expect(changeLanguage).not.toHaveBeenCalled();
    expect(el.props.targetLanguage).toBe("es-ES");
    changeLanguage.mockRestore();
  });
});
