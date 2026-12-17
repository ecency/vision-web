import { describe, it, expect, vi } from "vitest";

const deferreds: Record<string, () => void> = {};
vi.mock("@/features/i18n", () => ({
  loadLocale: vi.fn(
    (lang: string) => new Promise<void>((resolve) => (deferreds[lang] = resolve))
  )
}));
vi.mock("@/utils/dayjs", () => ({ setDayjsLocale: vi.fn(async () => undefined) }));

import i18next from "i18next";
import * as ls from "@/utils/local-storage";

/*
  PR #2249 review: the boot setLang("es-ES") can still be loading its chunk
  when the visitor picks fr-FR. If es-ES resolves last it must not win.
*/
describe("setLang stale-request guard", () => {
  it("a late boot setLang does not override a newer one", async () => {
    const changeLanguage = vi.spyOn(i18next, "changeLanguage").mockResolvedValue((() => "") as any);
    // Through the store entry first, as the app loads it (avoids an import cycle).
    await import("@/core/global-store");
    const { createGlobalActions } = await import("@/core/global-store/modules/global-module");
    let state: any = { lang: "en-US" };
    const set = (p: any) => (state = { ...state, ...p });
    const actions = createGlobalActions(set, () => state);

    const boot = actions.setLang("es-ES");
    const manual = actions.setLang("fr-FR");
    deferreds["fr-FR"]();
    expect(await manual).toBe(true);
    deferreds["es-ES"]();
    expect(await boot).toBe(false);

    expect(state.lang).toBe("fr-FR");
    expect(ls.get("lang")).toBe("fr-FR");
    expect(changeLanguage).toHaveBeenLastCalledWith("fr-FR");
    expect(changeLanguage).not.toHaveBeenCalledWith("es-ES");
    changeLanguage.mockRestore();
  });
});
