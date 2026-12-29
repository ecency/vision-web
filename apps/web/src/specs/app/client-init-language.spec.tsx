import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import * as ls from "@/utils/local-storage";

const { mockSetLang, mockMarkBoot, mockRefreshRate } = vi.hoisted(() => ({
  mockRefreshRate: vi.fn(),
  mockSetLang: vi.fn(async (_lang: string) => true),
  mockMarkBoot: vi.fn()
}));

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: null })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: any) => any) =>
    selector({
      setActiveUser: vi.fn(),
      initKeychain: vi.fn(),
      loadUsers: vi.fn(),
      setCurrency: vi.fn(),
      refreshCurrencyRate: mockRefreshRate,
      currency: "hbd",
      setLang: mockSetLang
    })
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useQueryClient: () => ({})
}));
// Partial mock: modules ClientInit pulls in (e.g. src/consts) read other SDK
// exports such as hiveTxUtils at import time.
vi.mock("@ecency/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@ecency/sdk")>();
  return {
    ...actual,
    getAccountFullQueryOptions: vi.fn(() => ({})),
    ConfigManager: { ...actual.ConfigManager, setQueryClient: vi.fn() }
  };
});
vi.mock("@/utils/console-msg", () => ({ installConsoleRecorder: vi.fn() }));
vi.mock("@ecency/render-helper", () => ({ setProxyBase: vi.fn() }));
vi.mock("@/features/pwa-install", () => ({}));
vi.mock("@/features/i18n/boot-language", () => ({ markBootLanguageApplied: mockMarkBoot }));
vi.mock("@/features/i18n", async () => {
  const actual = await vi.importActual<any>("@/features/i18n");
  return {
    langOptions: actual.langOptions,
    getStoredLang: actual.getStoredLang,
    initI18next: vi.fn(async () => undefined),
    detectBrowserLang: vi.fn(() => null)
  };
});

import { ClientInit } from "@/app/client-init";

/*
  ECENCY-NEXT-1FPX: ClientInit applies the saved language AFTER mount (the
  first render must match the server's en-US HTML). ?lang= is only handled by
  NavigationLocaleWatcher, which only /faq mounts, so elsewhere the saved
  language must still apply (PR #2249 review).
*/
describe("ClientInit post-mount language", () => {
  beforeEach(() => {
    localStorage.clear();
    mockSetLang.mockClear();
    mockMarkBoot.mockClear();
  });

  it("has the stored exchange rate looked at on every start", () => {
    render(<ClientInit />);
    expect(mockRefreshRate).toHaveBeenCalledTimes(1);
  });

  it("a non-FAQ page with ?lang applies the saved language", async () => {
    window.history.pushState({}, "", "/trending?lang=es");
    ls.set("lang", "de-DE");
    render(<ClientInit />);
    await waitFor(() => expect(mockSetLang).toHaveBeenCalledWith("de-DE"));
    await waitFor(() => expect(mockMarkBoot).toHaveBeenCalledWith("de-DE"));
  });

  it("/faq?lang leaves the switch to NavigationLocaleWatcher", async () => {
    window.history.pushState({}, "", "/faq?lang=es");
    ls.set("lang", "de-DE");
    render(<ClientInit />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockSetLang).not.toHaveBeenCalled();
  });

  it("does not re-mount when a newer switch superseded the boot one", async () => {
    window.history.pushState({}, "", "/trending");
    ls.set("lang", "de-DE");
    mockSetLang.mockResolvedValueOnce(false);
    render(<ClientInit />);
    await waitFor(() => expect(mockSetLang).toHaveBeenCalledWith("de-DE"));
    await new Promise((r) => setTimeout(r, 20));
    expect(mockMarkBoot).not.toHaveBeenCalled();
  });
});
