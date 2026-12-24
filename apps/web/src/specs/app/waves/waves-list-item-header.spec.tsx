import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
const store = { nsfw: false };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/waves"
}));
vi.mock("react-in-viewport", () => ({ useInViewport: () => ({ inViewport: false }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: null })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: typeof store) => unknown) => selector(store)
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    getEntryQuery: (entry: unknown) => ({ kind: "entry", entry }),
    useUpdateRepliesCount: () => ({ setRepliesCount: () => {} })
  }
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { kind?: string; entry?: unknown }) => ({
    data: options?.kind === "entry" ? options.entry : undefined
  })
}));
vi.mock("@ecency/sdk", () => ({
  getPromotedPostsQuery: () => ({ kind: "promoted" }),
  isHiddenPost: () => false
}));
vi.mock("@/api/mutations", () => ({ useCollectPageViewEvent: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/app/waves/_hooks", () => ({
  useMutedUsers: () => ({ data: [] }),
  useWaveImageGrid: () => {}
}));
vi.mock("@/app/waves/_context", () => ({ useOptionalWavesTagFilter: () => null }));
vi.mock("@/features/waves", () => ({
  WaveActions: () => <div data-testid="actions" />,
  WaveForm: () => null
}));
vi.mock("@/features/polls", () => ({
  PollWidget: () => null,
  useEntryPollExtractor: () => undefined
}));
vi.mock("@/features/pro", () => ({ ProBadge: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  )
}));
vi.mock("@/features/shared", () => ({
  EcencySourceBadge: () => null,
  UserAvatar: () => null,
  TimeLabel: () => <span>two hours ago</span>,
  PostContentRenderer: ({ value }: { value: string }) => (
    <div data-testid="body">
      <p>{value}</p>
      <img src="https://images.test/a.png" alt="" />
    </div>
  )
}));
vi.mock("@ui/modal", () => ({ Modal: () => null, ModalHeader: () => null }));
const openInNewTab = vi.fn();
vi.mock("@/utils/open-in-new-tab", () => ({ openInNewTab: (path: string) => openInNewTab(path) }));

import { WavesListItem } from "@/app/waves/_components/waves-list-item";
import { mockEntry } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

const open = () =>
  render(
    <WavesListItem
      i={0}
      now={0}
      item={
        { ...mockEntry({ author: "alice", permlink: "w1" }), host: "ecency.waves" } as WaveEntry
      }
    />
  );
const middle = () => new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
const arrow = () => screen.getByRole("button", { name: "waves.view-thread" });

describe("the header of a wave card", () => {
  beforeEach(() => {
    push.mockClear();
    openInNewTab.mockClear();
  });

  it("opens the wave like the rest of the card", () => {
    open();
    fireEvent.click(screen.getByText("two hours ago"));
    expect(push).toHaveBeenCalledExactlyOnceWith("/waves/alice/w1");
  });

  it("has an arrow that opens the wave, once, wherever it is hit", () => {
    open();
    fireEvent.click(arrow());
    expect(push).toHaveBeenCalledTimes(1);
    fireEvent.click(arrow().querySelector("svg")!);
    expect(push).toHaveBeenCalledTimes(2);
    fireEvent.click(arrow(), { ctrlKey: true });
    expect(openInNewTab).toHaveBeenCalledExactlyOnceWith("/waves/alice/w1");
    fireEvent(arrow().querySelector("svg")!, middle());
    expect(openInNewTab).toHaveBeenCalledTimes(2);
    fireEvent(arrow(), new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    expect(openInNewTab).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("leaves Enter to the link or the button that has the focus", () => {
    open();
    for (const element of [screen.getByText("alice"), arrow()]) {
      const enter = createEvent.keyDown(element, { key: "Enter" });
      fireEvent(element, enter);
      expect(enter.defaultPrevented).toBe(false);
    }
    expect(push).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("link", { name: /two hours ago/ }), { key: "Enter" });
    expect(push).toHaveBeenCalledTimes(1);
  });
});
