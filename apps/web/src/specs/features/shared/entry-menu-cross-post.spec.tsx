import { renderHook } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { createTestQueryClient, mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";

/**
 * The menu of a cross-post: what changes or shares the post is about the
 * cross-post itself, what is done with its content is about the original.
 */

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared/feedback", () => ({ success: vi.fn() }));
vi.mock("@/features/newsletter/author-send-eligibility", () => ({
  useAuthorSendTarget: () => null
}));
// Every dialog says which file it is and which post it got.
vi.mock("next/dynamic", () => ({
  default: (load: () => unknown) =>
    function Dialog({ entry, author, permlink }: any) {
      const file = /([\w-]+)(?:\/index)?(?:\.tsx?)?["'`]\)/.exec(String(load))?.[1];
      return <i data-dialog={file}>{`@${entry?.author ?? author}/${entry?.permlink ?? permlink}`}</i>;
    }
}));
vi.mock("@/core/caches", async () => ({
  ...(await vi.importActual<object>("@/core/caches")),
  getCommunityCache: () => ({
    queryKey: ["community-cache", "hive-1"],
    queryFn: async () => ({ name: "hive-1", team: [] }),
    initialData: { name: "hive-1", team: [] }
  }),
  useCommunityPin: () => ({ mutateAsync: vi.fn() })
}));
vi.mock("@/api/mutations", () => ({
  useDeleteComment: () => ({ mutateAsync: vi.fn() }),
  usePinToBlog: () => ({ mutateAsync: vi.fn() })
}));
const open = vi.hoisted(() => ({ all: false }));
vi.mock("@/features/shared/entry-menu/menu-items-generator", async () => {
  const actual = await vi.importActual<
    typeof import("@/features/shared/entry-menu/menu-items-generator")
  >("@/features/shared/entry-menu/menu-items-generator");
  return {
    ...actual,
    useMenuItemsGenerator: (...args: Parameters<typeof actual.useMenuItemsGenerator>) => {
      const menu = actual.useMenuItemsGenerator(...args);
      const all = { cross: true, share: true, mute: true, promote: true, recommend: true, translate: true };
      return open.all ? { ...menu, ...all } : menu;
    }
  };
});

import { EntryMenu } from "@/features/shared/entry-menu";
import { useMenuItemsGenerator } from "@/features/shared/entry-menu/menu-items-generator";

const ORIGINAL = mockEntry({ author: "alice", permlink: "orig", category: "photography" });
const CROSS_POST = {
  ...mockEntry({ author: "bob", permlink: "xp", category: "hive-1" }),
  original_entry: ORIGINAL
};
const logIn = (username: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: { username },
    username,
    account: undefined
  } as never);

it("cross-posts, translates, promotes and recommends the original, not the cross-post", () => {
  logIn("carol");
  open.all = true;
  const { container } = renderWithQueryClient(<EntryMenu entry={CROSS_POST} />);
  const dialogs = Object.fromEntries(
    [...container.querySelectorAll<HTMLElement>("[data-dialog]")].map((d) => [
      d.dataset.dialog,
      d.textContent
    ])
  );
  expect(dialogs).toEqual({
    "entry-share": "@bob/xp",
    "mute-btn": "@bob/xp",
    "cross-post": "@alice/orig",
    promote: "@alice/orig",
    "curation-recommend-btn": "@alice/orig",
    "entry-translate": "@alice/orig"
  });
  open.all = false;
});

it.each([
  ["alice", false],
  ["bob", true]
])("offers to recommend it to %s: %s", (username, offered) => {
  logIn(username);
  const client = createTestQueryClient();
  const { result } = renderHook(() => useMenuItemsGenerator(CROSS_POST, undefined, false), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });
  const labels = result.current.menuItems.map((item) => item.label);
  expect(labels.includes("curation-desk.recommend.menu-item")).toBe(offered);
  // The cross-post is still its own author's to edit.
  expect(labels.includes("g.edit")).toBe(username === "bob");
});
