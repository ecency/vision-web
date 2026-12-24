import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeneralAssetTransaction } from "@ecency/sdk";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({ ...(await vi.importActual<object>("@ecency/sdk")) }));
vi.mock("@/features/shared", () => ({ ProfileLink: () => null, UserAvatar: () => null }));

import { ProfileWalletTokenHistory } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-history";
import { ProfileWalletTokenHistoryHiveItem } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-history-hive-item";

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
