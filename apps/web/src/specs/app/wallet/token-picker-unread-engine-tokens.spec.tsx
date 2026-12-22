import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderWithQueryClient } from "@/specs/test-utils";

const mocks = vi.hoisted(() => ({ save: vi.fn(), layer2: [] as { symbol: string; name: string }[] }));

vi.mock("next/navigation", () => ({ useParams: () => ({ username: "alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: { username: "alice" } }) }));
vi.mock("@/utils/user-token", () => ({ getAccessToken: () => undefined }));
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
          { symbol: "BEE", type: "ENGINE", meta: { show: true } },
          { symbol: "BTC", type: "CHAIN", meta: { address: "a", show: true } }
        ]
      }
    })
  })
}));
vi.mock("@ecency/sdk/wallets", () => ({
  EcencyWalletCurrency: { BTC: "BTC" },
  getAccountWalletListQueryOptions: () => ({ queryKey: ["list"], queryFn: () => ["HIVE", "LEO", "BEE", "BTC"] }),
  getAllTokensListQueryOptions: () => ({
    queryKey: ["all"],
    queryFn: () => ({ basic: ["HIVE"], external: ["BTC"], layer2: mocks.layer2 })
  }),
  useSaveWalletInformationToMetadata: () => ({ mutateAsync: mocks.save })
}));

import { ProfileWalletTokenPicker } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-token-picker";

async function toggleAndSave(row: string) {
  renderWithQueryClient(<ProfileWalletTokenPicker />);
  fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
  await screen.findByText(row);
  const boxes = await screen.findAllByRole("checkbox");
  fireEvent.click(boxes.find((box) => box.parentElement?.textContent?.includes(row))!);
  fireEvent.click(screen.getByText("g.save"));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  return (mocks.save.mock.calls[0][0] as { currency: string; type: string }[])
    .filter((t) => t.type === "ENGINE")
    .map((t) => t.currency);
}

describe("wallet token picker", () => {
  beforeEach(() => {
    mocks.save.mockReset().mockResolvedValue(undefined);
  });

  // The profile's token list is written as a whole: a token left out of it is deleted.
  it("keeps saved Hive Engine tokens it could not show", async () => {
    mocks.layer2 = [];
    expect(await toggleAndSave("BTC")).toEqual(["LEO", "BEE"]);
  });

  it("removes a Hive Engine token that was shown and unticked", async () => {
    mocks.layer2 = [
      { symbol: "LEO", name: "Leo token" },
      { symbol: "BEE", name: "Bee token" }
    ];
    expect(await toggleAndSave("Leo token")).toEqual(["BEE"]);
  });

  it("removes an unticked token though the list was read again without it", async () => {
    mocks.layer2 = [
      { symbol: "LEO", name: "Leo token" },
      { symbol: "BEE", name: "Bee token" }
    ];
    const { queryClient } = renderWithQueryClient(<ProfileWalletTokenPicker />);
    fireEvent.click(await screen.findByText("profile-wallet.setup-tokens"));
    await screen.findByText("Leo token");
    const boxes = await screen.findAllByRole("checkbox");
    fireEvent.click(boxes.find((box) => box.parentElement?.textContent?.includes("Leo token"))!);
    act(() => void queryClient.setQueryData(["all"], { basic: ["HIVE"], external: ["BTC"], layer2: [] }));
    await waitFor(() => expect(screen.queryByText("Leo token")).toBeNull());
    fireEvent.click(screen.getByText("g.save"));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    const saved = mocks.save.mock.calls[0][0] as { currency: string }[];
    expect(saved.map((t) => t.currency)).toContain("BEE");
    expect(saved.map((t) => t.currency)).not.toContain("LEO");
  });
});
