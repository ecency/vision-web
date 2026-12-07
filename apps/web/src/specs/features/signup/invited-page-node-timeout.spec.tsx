import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

const timeout = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
const lookup = vi.fn<() => Promise<unknown[]>>();

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountsQueryOptions: vi.fn((names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: () => lookup()
  }))
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  b64uEnc: vi.fn(() => "encoded"),
  getUsernameError: vi.fn(() => ""),
  handleInvalid: vi.fn(),
  handleOnInput: vi.fn(),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@ecency/sdk/wallets", () => ({
  deriveHiveMasterPasswordKeys: vi.fn(() => ({
    owner: "5Jowner", active: "5Jactive", posting: "5Jposting", memo: "5Jmemo",
    ownerPubkey: "STMowner", activePubkey: "STMactive",
    postingPubkey: "STMposting", memoPubkey: "STMmemo"
  }))
}));
vi.mock("@/utils/master-password", () => ({
  generateMasterPassword: vi.fn(() => "P5TestMasterPassword123456")
}));
vi.mock("@/features/wallet", () => ({ useDownloadKeys: vi.fn(() => vi.fn()) }));
vi.mock("@/utils/clipboard", () => ({ clipboard: vi.fn() }));
vi.mock("@/features/shared/feedback", () => ({ error: vi.fn(), success: vi.fn() }));
// Run the debounced username check as soon as the name changes.
vi.mock("react-use/lib/useDebounce", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const useDebounceNow = (fn: () => void, _ms: number, deps: unknown[]) => React.useEffect(fn, deps);
  return { __esModule: true, default: useDebounceNow };
});

import InvitedSignupPage from "@/app/signup/invited/page";
import { error } from "@/features/shared/feedback";

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("InvitedSignupPage when Hive nodes time out", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

  beforeEach(() => {
    vi.clearAllMocks();
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  it("does not leave an unhandled rejection from the username check", async () => {
    lookup.mockImplementation(() => Promise.reject(timeout()));
    renderWithQueryClient(<InvitedSignupPage />);
    fireEvent.change(screen.getByPlaceholderText("sign-up.username"), { target: { value: "alice" } });
    await flush();
    await flush();
    expect(lookup).toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("shows a server error on continue instead of failing silently", async () => {
    lookup.mockImplementation(() => Promise.reject(timeout()));
    renderWithQueryClient(<InvitedSignupPage />);
    fireEvent.change(screen.getByPlaceholderText("sign-up.username"), { target: { value: "alice" } });
    fireEvent.change(screen.getByPlaceholderText("sign-up.email"), { target: { value: "a@example.com" } });
    await flush();
    fireEvent.click(screen.getByText("g.continue"));
    await flush();
    await flush();
    expect(error).toHaveBeenCalledWith("g.server-error");
    expect(screen.queryByText("P5TestMasterPassword123456")).not.toBeInTheDocument();
    expect(unhandled).toEqual([]);
  });

  it("ignores a late answer for a name the user already changed", async () => {
    let answerFirst: (v: unknown[]) => void = () => {};
    lookup
      .mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }))
      .mockResolvedValue([]);
    renderWithQueryClient(<InvitedSignupPage />);
    const input = screen.getByPlaceholderText("sign-up.username");
    fireEvent.change(input, { target: { value: "alice" } });
    await flush();
    fireEvent.change(input, { target: { value: "alice1" } });
    await flush();
    await act(async () => { answerFirst([{ name: "alice" }]); });
    await flush();
    expect(screen.queryByText("sign-up.username-exists")).not.toBeInTheDocument();
  });

  it("still continues when the name is free", async () => {
    lookup.mockResolvedValue([]);
    renderWithQueryClient(<InvitedSignupPage />);
    fireEvent.change(screen.getByPlaceholderText("sign-up.username"), { target: { value: "alice" } });
    fireEvent.change(screen.getByPlaceholderText("sign-up.email"), { target: { value: "a@example.com" } });
    await flush();
    fireEvent.click(screen.getByText("g.continue"));
    await flush();
    expect(error).not.toHaveBeenCalled();
    expect(screen.getByText("P5TestMasterPassword123456")).toBeInTheDocument();
  });
});
