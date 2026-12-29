import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const lookup = vi.hoisted(() => vi.fn());
const pendingSignup = vi.hoisted(() => vi.fn());
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountsQueryOptions: (names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: () => lookup(names[0])
  }),
  checkUsernameWalletsPendingQueryOptions: (name: string) => ({
    queryKey: ["wallets-pending", name],
    queryFn: () => pendingSignup(name)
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
    pendingSignup.mockReset().mockResolvedValue({ exist: false });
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
    // Said to who can not see it, and again with the field.
    expect(screen.getByRole("status")).toHaveTextContent(message);
    expect(field()).toHaveAccessibleDescription(message);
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

  it("does not say nothing while there is no connection", async () => {
    onlineManager.setOnline(false);
    await type("newname");
    expect(checking()).toBeInTheDocument();
    expect(lookup).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await pass(50);
    expect(screen.getByText("signup-wallets.intro.available")).toBeInTheDocument();
  });

  it("says when a name could not be checked, and checks it again", async () => {
    lookup.mockRejectedValue(new Error("Failed to fetch"));
    await type("newname");
    await pass(30_000);
    expect(screen.getByRole("status")).toHaveTextContent("signup-wallets.intro.check-failed");
    expect(onAvailable).not.toHaveBeenCalledWith("newname");

    lookup.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "g.try-again" }));
    await pass(50);
    expect(screen.getByRole("status")).toHaveTextContent("signup-wallets.intro.available");
    expect(onAvailable).toHaveBeenLastCalledWith("newname");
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

  it("does not call a name free that somebody else waits for", async () => {
    let answer!: (result: object) => void;
    pendingSignup.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await type("newname");
    await pass(50);
    expect(checking()).toBeInTheDocument();
    expect(onAvailable).not.toHaveBeenCalledWith("newname");
    answer({ exist: true });
    await pass(50);
    expect(screen.getByRole("status")).toHaveTextContent("sign-up.username-in-use");
    expect(onAvailable).not.toHaveBeenCalledWith("newname");
  });

  it("lets the name pass when only that could not be found out: the signup itself checks it again", async () => {
    pendingSignup.mockRejectedValue(new Error("down"));
    await type("newname");
    await pass(50);
    expect(onAvailable).toHaveBeenLastCalledWith("newname");
    expect(pendingSignup).toHaveBeenCalledTimes(1);
  });

  it("says it also of the name the visitor comes back with", async () => {
    cleanup();
    pendingSignup.mockResolvedValue({ exist: true });
    renderWithQueryClient(
      <SignupWalletChooseUsername initialUsername="newname" onAvailableUsername={onAvailable} />
    );
    await pass(600);
    await pass(50);
    expect(screen.getByRole("status")).toHaveTextContent("sign-up.username-in-use");
    expect(onAvailable).not.toHaveBeenCalledWith("newname");
  });

  it("does not ask about a name that can not be one", async () => {
    await type("my_name");
    await pass(50);
    expect(pendingSignup).not.toHaveBeenCalled();
  });
});
