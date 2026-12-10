import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const lookup = vi.fn(async (_name: string) => []);
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  getUsernameError: vi.fn(() => null)
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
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

describe("SignupWalletChooseUsername", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not restart the wait when only the case of a pending name changes", async () => {
    const onAvailable = vi.fn();
    lookup.mockClear();
    renderWithQueryClient(
      <SignupWalletChooseUsername initialUsername="" onAvailableUsername={onAvailable} />
    );
    const input = screen.getByPlaceholderText("Set your Hive username");

    fireEvent.change(input, { target: { value: "newname" } });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    // a change of case alone 400 ms in
    fireEvent.change(input, { target: { value: "Newname" } });
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    // 550 ms after "newname": its wait of 500 ms has run out, so the name is being checked
    expect(lookup).toHaveBeenCalledWith("newname");
  });
});
