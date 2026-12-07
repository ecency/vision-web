import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

const lookup = vi.fn<(name: string) => Promise<unknown[]>>();
const timeout = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountsQueryOptions: vi.fn((names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: () => lookup(names[0])
  }))
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  getUsernameError: vi.fn(() => ""),
  handleInvalid: vi.fn(),
  handleOnInput: vi.fn(),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("next/navigation", () => ({
  useSearchParams: vi.fn(() => ({ get: () => null })),
  useRouter: vi.fn(() => ({ push: vi.fn() }))
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (s: { toggleUiProp: () => void }) => unknown) => select({ toggleUiProp: vi.fn() })
}));
vi.mock("@/features/shared/feedback", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/features/shared/turnstile", () => ({ Turnstile: () => null }));
vi.mock("@/features/shared/purchase-stripe/stripe-config", () => ({ isStripeEnabled: () => false }));
vi.mock("@/features/shared/purchase-stripe/stripe-account-checkout", () => ({ StripeAccountCheckout: () => null }));
vi.mock("@/features/shared/purchase-stripe/use-stripe-account-purchase", () => ({ STRIPE_ACCOUNT_USD: 3 }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,") } }));
vi.mock("react-use/lib/useDebounce", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const useDebounceNow = (fn: () => void, _ms: number, deps: unknown[]) => React.useEffect(fn, deps);
  return { __esModule: true, default: useDebounceNow };
});

import { PremiumSignUp } from "@/app/signup/premium/_page";
import { error } from "@/features/shared/feedback";
import qrcode from "qrcode";

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function fillAndSubmit() {
  fireEvent.change(screen.getByPlaceholderText("sign-up.username"), { target: { value: "alice" } });
  fireEvent.change(screen.getByPlaceholderText("sign-up.email"), { target: { value: "a@example.com" } });
  fireEvent.change(screen.getByPlaceholderText("sign-up.ref"), { target: { value: "bob" } });
  await flush();
  fireEvent.submit(screen.getByPlaceholderText("sign-up.username").closest("form")!);
  await flush();
  await flush();
}

describe("PremiumSignUp when Hive nodes time out", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  it("does not leave an unhandled rejection from the username check", async () => {
    lookup.mockImplementation(() => Promise.reject(timeout()));
    renderWithQueryClient(<PremiumSignUp />);
    fireEvent.change(screen.getByPlaceholderText("sign-up.username"), { target: { value: "alice" } });
    await flush();
    await flush();
    expect(lookup).toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("shows a server error and stops when the referral lookup times out", async () => {
    lookup.mockImplementation((name) => (name === "bob" ? Promise.reject(timeout()) : Promise.resolve([])));
    renderWithQueryClient(<PremiumSignUp />);
    await fillAndSubmit();
    expect(lookup).toHaveBeenCalledWith("bob");
    expect(error).toHaveBeenCalledWith("g.server-error");
    expect(screen.queryByText("sign-up.referral-invalid")).not.toBeInTheDocument();
    expect(qrcode.toDataURL).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("shows a server error and stops when the final username lookup times out", async () => {
    lookup.mockImplementation((name) => (name === "alice" ? Promise.reject(timeout()) : Promise.resolve([{ name }])));
    renderWithQueryClient(<PremiumSignUp />);
    await fillAndSubmit();
    expect(error).toHaveBeenCalledWith("g.server-error");
    expect(qrcode.toDataURL).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("goes on to payment when both lookups answer", async () => {
    lookup.mockImplementation((name) => Promise.resolve(name === "bob" ? [{ name }] : []));
    renderWithQueryClient(<PremiumSignUp />);
    await fillAndSubmit();
    expect(error).not.toHaveBeenCalled();
    expect(qrcode.toDataURL).toHaveBeenCalled();
  });
});
