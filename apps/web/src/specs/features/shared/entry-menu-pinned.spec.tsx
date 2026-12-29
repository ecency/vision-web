import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createTestQueryClient, mockEntry } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";

// One router for all renders, as the real one: the menu is made again when it changes.
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared/feedback", () => ({ success: vi.fn() }));
vi.mock("@/features/newsletter/author-send-eligibility", () => ({
  useAuthorSendTarget: () => null
}));

import { useMenuItemsGenerator } from "@/features/shared/entry-menu/menu-items-generator";

const entry = mockEntry({ author: "alice", permlink: "the-pinned-one" });
const activeUser = { username: "alice" };
const account = (pinned?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser,
    username: "alice",
    account: pinned === undefined ? undefined : { name: "alice", profile: { pinned } }
  } as never);

it("offers to unpin a pinned post, also when the account arrives after the menu was made", async () => {
  account();
  const client = createTestQueryClient();
  const { result, rerender } = renderHook(
    () => useMenuItemsGenerator(entry, undefined, false, undefined),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      )
    }
  );
  const labels = () => result.current.menuItems.map((item) => item.label);
  expect(labels()).toContain("entry-menu.pin-to-blog");

  account("the-pinned-one");
  await act(async () => rerender());
  expect(labels()).toContain("entry-menu.unpin-from-blog");
  expect(labels()).not.toContain("entry-menu.pin-to-blog");
});
