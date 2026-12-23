import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const mocks = vi.hoisted(() => ({ save: vi.fn() }));

vi.mock("next/navigation", () => ({ useParams: () => ({ username: "alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/utils/user-token", () => ({ getAccessToken: () => "token" }));
vi.mock("@/features/wallet", () => ({ getTokenLogo: () => null }));
vi.mock("@/features/shared", () => ({ SearchBox: () => null }));
vi.mock("@/utils", () => ({ getSdkAuthContext: () => ({}), getUser: () => ({}), random: () => 1 }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({
    queryKey: ["account"],
    queryFn: () => ({
      name: "alice",
      profile: {
        tokens: [
          { symbol: "LEO", type: "ENGINE", meta: { show: true } },
          { symbol: "BTC", type: "CHAIN", meta: { address: "bc1-mine", show: false } },
          // Written by another program: not a text.
          { symbol: "SOL", type: "CHAIN", meta: { address: { value: "so1" }, show: false } }
        ]
      }
    })
  }),
  // What the signup service has stored for this name. Nobody has confirmed that it is the owner's.
  checkUsernameWalletsPendingQueryOptions: () => ({
    queryKey: ["pending"],
    queryFn: () => ({
      exist: true,
      tokens: [{ symbol: "ETH", type: "CHAIN", address: "0x-stored" }]
    })
  })
}));
vi.mock("@ecency/sdk/wallets", () => ({
  EcencyWalletCurrency: { BTC: "BTC", ETH: "ETH", SOL: "SOL" },
  getAccountWalletListQueryOptions: () => ({ queryKey: ["list"], queryFn: () => ["HIVE", "LEO"] }),
  getAllTokensListQueryOptions: () => ({
    queryKey: ["all"],
    queryFn: () => ({
      basic: ["HIVE"],
      external: ["BTC", "ETH", "SOL"],
      layer2: [{ symbol: "LEO", name: "Leo token" }]
    })
  }),
  useSaveWalletInformationToMetadata: () => ({ mutateAsync: mocks.save })
}));

import { ProfileWalletTokenPicker } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-token-picker";

async function open() {
  renderWithQueryClient(<ProfileWalletTokenPicker />);
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText("ETH");
  await screen.findByText("Leo token");
}

async function tickAndSave(row: string) {
  const boxes = screen.getAllByRole("checkbox");
  fireEvent.click(boxes.find((box) => box.parentElement?.textContent?.includes(row))!);
  fireEvent.click(screen.getByText("g.save"));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  return mocks.save.mock.calls[0][0] as { currency: string; address?: string; show?: boolean }[];
}

describe("addresses in the wallet token picker", () => {
  beforeEach(() => {
    mocks.save.mockReset().mockResolvedValue(undefined);
  });

  it("shows the address that a tick would put into the profile", async () => {
    await open();
    expect(screen.getByText("bc1-mine")).toBeTruthy();
    expect(within(screen.getByText("ETH").closest("li, div")!).getByText("0x-stored")).toBeTruthy();
  });

  it("does not write an address that is not in the profile and was not ticked", async () => {
    await open();
    const saved = await tickAndSave("Leo token");
    expect(saved.map((t) => t.currency)).not.toContain("ETH");
    // One that is in the profile stays, hidden as before.
    expect(saved.find((t) => t.currency === "BTC")).toMatchObject({
      address: "bc1-mine",
      show: false
    });
  });

  it("writes an address that was ticked", async () => {
    await open();
    const saved = await tickAndSave("ETH");
    expect(saved.find((t) => t.currency === "ETH")).toMatchObject({
      address: "0x-stored",
      show: true
    });
  });
});
