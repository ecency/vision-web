import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneralAssetTransaction } from "@ecency/sdk";
import {
  cleanupModalContainers,
  createTestQueryClient,
  renderWithQueryClient,
  setupModalContainers
} from "@/specs/test-utils";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getDynamicPropsQueryOptions: () => ({
    queryKey: ["props"],
    queryFn: async () => ({ hivePerMVests: 600 })
  }),
  getHivePowerDelegatingsQueryOptions: () => ({ queryKey: ["received"], queryFn: async () => [] })
}));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  UserAvatar: () => null
}));

import { ProfileWalletTokenHistory } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-history";
import { ProfileWalletTokenHistoryHiveItem } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-history-hive-item";
import { ReceivedVesting } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/received-vesting-dialog";

beforeEach(setupModalContainers);
afterEach(cleanupModalContainers);

it("finds a delegator on every page of the list", () => {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(["props"], { hivePerMVests: 600 });
  queryClient.setQueryData(
    ["received"],
    Array.from({ length: 20 }, (_, i) => ({
      delegator: `user${i + 1}`,
      vesting_shares: "1000.000000 VESTS"
    }))
  );
  renderWithQueryClient(<ReceivedVesting username="alice" show={true} setShow={vi.fn()} />, {
    queryClient
  });
  const search = screen.getByPlaceholderText("friends.search-placeholder");
  expect(screen.queryByText("user19")).toBeNull();

  fireEvent.change(search, { target: { value: "user19" } });
  expect(screen.getByText("user19")).toBeInTheDocument();
  // One match has no second page.
  expect(screen.queryByRole("button", { name: "2" })).toBeNull();

  // A search from a later page starts at the first page of its matches.
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(screen.getByText("3"));
  expect(screen.getByText("user19")).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "user2" } });
  expect(screen.getByText("user2")).toBeInTheDocument();
  expect(screen.getByText("user20")).toBeInTheDocument();
});

const zone = process.env.TZ;

describe("times of the wallet history", () => {
  afterEach(() => {
    process.env.TZ = zone;
  });

  const showHive = (timestamp: string | number) =>
    render(
      <ProfileWalletTokenHistoryHiveItem
        icon={null}
        type="transfer"
        timestamp={timestamp}
        numbers="1"
      />
    );

  it("has 24 hours", () => {
    process.env.TZ = "UTC";
    showHive("2026-12-23T18:30:00");
    expect(screen.getByText("23.12.2026 18:30")).toBeInTheDocument();
  });

  it("is the reader's own time for a time of the chain", () => {
    process.env.TZ = "America/New_York";
    showHive("2026-12-24T03:30:00");
    expect(screen.getByText("23.12.2026 22:30")).toBeInTheDocument();
  });

  it("takes a time in milliseconds as it is", () => {
    process.env.TZ = "America/New_York";
    showHive(Date.UTC(2026, 11, 24, 3, 30));
    expect(screen.getByText("23.12.2026 22:30")).toBeInTheDocument();
  });

  it("has 24 hours in the Points list", () => {
    process.env.TZ = "UTC";
    const data = [
      {
        id: 1,
        type: 10,
        created: new Date(Date.UTC(2026, 11, 23, 18, 30)),
        results: [{ amount: "1", asset: "POINTS" }]
      }
    ] as unknown as GeneralAssetTransaction[];
    render(<ProfileWalletTokenHistory data={data} action={null} />);
    expect(screen.getByText("23.12.2026 18:30")).toBeInTheDocument();
  });
});
