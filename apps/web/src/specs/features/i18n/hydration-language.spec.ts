import { describe, expect, it } from "vitest";
import * as ls from "@/utils/local-storage";

// Loaded through the store entry (as the app does) to avoid an import cycle.
const loadStore = async () => (await import("@/core/global-store/modules/global-module")).createGlobalState;
const loadI18n = async () => (await import("@/features/i18n")).getStoredLang;

/*
  ECENCY-NEXT-1FPX: the server always renders en-US. Seeding the first client
  render with the saved language made translated text differ from the server
  HTML (React #418), React tore the tree down, and the streaming $RS script
  then read parentNode of a removed placeholder. The first render must start
  on en-US; the saved language is applied after mount (ClientInit → setLang).
*/
describe("first client render language (ECENCY-NEXT-1FPX)", () => {
  it("the global store starts on en-US even with a saved language", async () => {
    ls.set("lang", "es-ES");
    await import("@/core/global-store");
    const createGlobalState = await loadStore();
    expect(createGlobalState().lang).toBe("en-US");
  });

  it("exposes the saved language for the post-mount switch", async () => {
    ls.set("lang", "es-ES");
    const getStoredLang = await loadI18n();
    expect(getStoredLang()).toBe("es-ES");
  });

  it("ignores an unsupported saved language", async () => {
    ls.set("lang", "xx-YY");
    ls.set("current-language", "xx-YY");
    const getStoredLang = await loadI18n();
    expect(getStoredLang()).toBeNull();
  });
});
