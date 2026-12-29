import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountsQueryOptions: (names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: () => lookup(names[0])
  }),
  checkUsernameWalletsPendingQueryOptions: (name: string) => ({
    queryKey: ["wallets-pending", name],
    queryFn: async () => ({ exist: false })
  })
}));

import { SignupWalletChooseUsername } from "@/app/signup/wallet/_components/steps/signup-wallet-choose-username";

describe("the name for a signup with a wallet", () => {
  const onAvailable = vi.fn();
  const field = () => screen.getByPlaceholderText("Set your Hive username");
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const type = async (value: string) => {
    fireEvent.focus(field());
    fireEvent.change(field(), { target: { value } });
    await pass(600);
  };
  const checking = () => screen.queryByText("signup-wallets.intro.checking");

  beforeEach(() => {
    vi.useFakeTimers();
    onAvailable.mockClear();
    lookup.mockReset().mockResolvedValue([]);
    renderWithQueryClient(
      <SignupWalletChooseUsername initialUsername="" onAvailableUsername={onAvailable} />
    );
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["my_name", "sign-up.username-contains-symbols-error"],
    ["ab", "sign-up.username-min-length-error"],
    ["1abc", "sign-up.username-starts-number"],
    ["a-name-that-is-too-long", "sign-up.username-max-length-error"]
  ])("says what is wrong with %s", async (name, message) => {
    await type(name);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(checking()).toBeNull();
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(onAvailable).not.toHaveBeenCalledWith(name);
  });

  it("asks for a name when the field is left without one, not before", async () => {
    await pass(600);
    expect(checking()).toBeNull();
    fireEvent.focus(field());
    await pass(600);
    expect(screen.queryByText("sign-up.username-required")).toBeNull();
    fireEvent.change(field(), { target: { value: "n" } });
    await pass(100);
    expect(screen.queryByText("sign-up.username-required")).toBeNull();
    fireEvent.change(field(), { target: { value: "" } });
    fireEvent.blur(field());
    await pass(600);
    expect(screen.getByText("sign-up.username-required")).toBeInTheDocument();
  });

  it("still looks up a name that is right", async () => {
    let answer!: (accounts: unknown[]) => void;
    lookup.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await type("newname");
    expect(checking()).toBeInTheDocument();
    answer([]);
    await pass(50);
    expect(screen.getByText("signup-wallets.intro.available")).toBeInTheDocument();
    expect(onAvailable).toHaveBeenLastCalledWith("newname");
  });
});
