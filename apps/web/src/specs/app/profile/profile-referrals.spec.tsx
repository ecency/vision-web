import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";

const server = vi.hoisted(() => ({ total: 65, asked: [] as number[], failFrom: Infinity }));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getReferralsInfiniteQueryOptions: () => ({
    queryKey: ["referrals"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      server.asked.push(pageParam);
      if (pageParam >= server.failFrom) throw new Error("down");
      return Array.from({ length: Math.min(20, server.total - pageParam) }, (_, i) => ({
        id: pageParam + i + 1,
        username: `user${pageParam + i + 1}`,
        created: "2026-01-01T00:00:00",
        rewarded: 1
      }));
    },
    getNextPageParam: (last: { id: number }[]) => last[last.length - 1]?.id
  }),
  getReferralsStatsQueryOptions: () => ({
    queryKey: ["referral-stats"],
    queryFn: async () => ({ total: server.total })
  })
}));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: ({ username }: { username: string }) => <b data-testid="row">{username}</b>,
  UserAvatar: () => null
}));
vi.mock("@/features/shared/transfer", () => ({ Transfer: () => null }));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/_components/profile-referrals/profile-referral-header",
  () => ({ ProfileReferralHeader: () => null })
);

import { ProfileReferrals } from "@/app/(dynamicPages)/profile/[username]/_components/profile-referrals";

const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const open = async (page: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: page })));

beforeEach(async () => {
  Object.assign(server, { asked: [], failFrom: Infinity });
  renderWithQueryClient(<ProfileReferrals account={mockFullAccount({ name: "alice" })} />);
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
});

describe("referrals", () => {
  it("shows every row of a page", async () => {
    expect(rows()).toHaveLength(20);
    expect(rows()[0]).toBe("user1");
    await open("2");
    await waitFor(() => expect(rows()[0]).toBe("user21"));
    expect(rows()).toHaveLength(20);
  });

  it("loads what is needed for a page further down, and no more", async () => {
    await open("3");
    await waitFor(() => expect(rows()[0]).toBe("user41"));
    expect(server.asked).toEqual([0, 20, 40]);
  });

  it("asks once for a page that cannot be read, and again on the next click", async () => {
    server.failFrom = 20;
    await open("3");
    await waitFor(() => expect(server.asked).toEqual([0, 20]));
    await act(async () => {});
    expect(server.asked).toEqual([0, 20]);

    server.failFrom = Infinity;
    await open("2");
    await waitFor(() => expect(rows()[0]).toBe("user21"));
  });
});
