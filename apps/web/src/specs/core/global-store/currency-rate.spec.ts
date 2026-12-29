import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ls from "@/utils/local-storage";

const getCurrencyRate = vi.hoisted(() => vi.fn());
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getCurrencyRate
}));
const success = vi.hoisted(() => vi.fn());
vi.mock("@/features/shared/feedback", () => ({ success }));

// Through the store entry first, as the app loads it (avoids an import cycle).
import "@/core/global-store";
import { createGlobalActions, createGlobalState } from "@/core/global-store/modules/global-module";

/** The store as a visitor has it who comes back with a currency chosen earlier. */
function open() {
  let state = createGlobalState();
  const actions = createGlobalActions(
    (next) => void (state = { ...state, ...next }),
    () => state
  );
  return { actions, rate: () => state.currencyRate };
}

const DAY = 24 * 60 * 60 * 1000;

describe("the exchange rate of the chosen currency", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z"), toFake: ["Date"] });
    localStorage.clear();
    getCurrencyRate.mockReset().mockResolvedValue(30);
    await open().actions.setCurrency("try");
    success.mockClear();
    getCurrencyRate.mockClear().mockResolvedValue(45);
  });
  afterEach(() => vi.useRealTimers());

  it("is read again on a later day, without a message", async () => {
    vi.setSystemTime(Date.now() + DAY);
    const { actions, rate } = open();
    expect(rate()).toBe(30);
    await actions.refreshCurrencyRate();
    expect(getCurrencyRate).toHaveBeenCalledWith("try");
    expect(rate()).toBe(45);
    expect(open().rate()).toBe(45);
    expect(success).not.toHaveBeenCalled();

    await open().actions.refreshCurrencyRate();
    expect(getCurrencyRate).toHaveBeenCalledTimes(1);
  });

  it("is read again when it was stored without a date", async () => {
    ls.remove("currency_rate_date");
    const { actions, rate } = open();
    await actions.refreshCurrencyRate();
    expect(rate()).toBe(45);
  });

  it.each([
    ["the request fails", () => getCurrencyRate.mockRejectedValue(new Error("429"))],
    ["the answer has no rate", () => getCurrencyRate.mockResolvedValue(undefined)]
  ])("stays when %s, and is asked for again the next time", async (_, answer) => {
    vi.setSystemTime(Date.now() + DAY);
    answer();
    const { actions, rate } = open();
    await actions.refreshCurrencyRate();
    expect(rate()).toBe(30);
    getCurrencyRate.mockResolvedValue(45);
    await actions.refreshCurrencyRate();
    expect(rate()).toBe(45);
  });

  it("does not become the one of a currency that another tab chose in the meantime", async () => {
    vi.setSystemTime(Date.now() + DAY);
    let answer!: (rate: number) => void;
    getCurrencyRate.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const here = open();
    const refresh = here.actions.refreshCurrencyRate();
    getCurrencyRate.mockResolvedValue(90);
    await open().actions.setCurrency("inr");
    answer(45);
    await refresh;
    expect(here.rate()).toBe(45);
    expect(open().rate()).toBe(90);
  });

  it("is not asked for the site's own currency", async () => {
    await open().actions.setCurrency("hbd");
    getCurrencyRate.mockClear();
    vi.setSystemTime(Date.now() + DAY);
    await open().actions.refreshCurrencyRate();
    expect(getCurrencyRate).not.toHaveBeenCalled();
  });

  it("keeps the old currency when a new one has no rate", async () => {
    getCurrencyRate.mockResolvedValue(undefined);
    await expect(open().actions.setCurrency("ngn")).rejects.toThrow("g.server-error");
    getCurrencyRate.mockRejectedValue(new TypeError("Cannot read properties of undefined"));
    await expect(open().actions.setCurrency("ngn")).rejects.toThrow("g.server-error");
    expect(ls.get("currency")).toBe("try");
  });
});
