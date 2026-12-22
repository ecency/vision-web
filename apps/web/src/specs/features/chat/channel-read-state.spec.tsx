import { useEffect } from "react";
import { act, screen } from "@testing-library/react";
import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MattermostChannelView } from "@/features/chat/mattermost-channel-view";
import type { MattermostPost, MattermostPostsResponse } from "@/features/chat/mattermost-api";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";

let list: {
  groupedPosts: { post: MattermostPost; index: number }[];
  showUnreadDivider: boolean;
  firstUnreadIndex: number;
  initialScrollIndex?: number;
  onAtBottomStateChange: (atBottom: boolean) => void;
};
let listsDrawn: number;
vi.mock("@/features/chat/components/virtualized-message-list", () => ({
  VirtualizedMessageList: (props: typeof list) => {
    list = props;
    useEffect(() => void listsDrawn++, []);
    return null;
  }
}));
vi.mock("@/features/chat/components/channel-header", () => ({ ChannelHeader: () => null }));
vi.mock("@/features/chat/components/message-input", () => ({ MessageInput: () => null }));
vi.mock("@/features/chat/hooks/use-channel-websocket", () => ({
  useChannelWebSocket: () => ({
    typingUsernames: [],
    unknownTypingUserIds: [],
    clearQueuedTyping: vi.fn(),
    onComposerTextChange: vi.fn()
  })
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(address),
  usePathname: () => "/chats/c1"
}));

const post = (create_at: number, user_id = "bob") =>
  ({ id: `p${create_at}`, create_at, user_id, message: `m${create_at}`, channel_id: "c1", type: "" }) as MattermostPost;

let server: { posts: MattermostPost[]; last_viewed_at: number; viewFails: boolean; isDown: boolean };
let address: string;
let calls: string[];
let client: QueryClient;
let hidden: boolean;

const count = (call: string) => calls.filter((c) => c === call).length;
const views = () => count("POST /api/mattermost/channels/c1/view");
const wait = async (ms: number) => {
  // act() draws when it ends, and what that starts needs a moment of its own.
  for (const step of [ms, 1, 1]) await act(async () => void (await vi.advanceTimersByTimeAsync(step)));
};

/** The way a message comes in over the websocket. Only while the channel is open. */
const arrive = async (...posts: MattermostPost[]) => {
  server.posts = [...server.posts, ...posts];
  client.setQueryData<InfiniteData<MattermostPostsResponse>>(
    ["mattermost-posts-infinite", "c1"],
    (data) => data && { ...data, pages: [{ ...data.pages[0], posts: [...data.pages[0].posts, ...posts] }] }
  );
  await wait(10);
};
const scroll = async (atBottom: boolean, ms = 1100) => {
  await act(async () => list.onAtBottomStateChange(atBottom));
  await wait(ms);
};
const switchTab = async (away: boolean) => {
  hidden = away;
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await wait(1100);
};
const shown = () => list.groupedPosts.map(({ post }) => post.id);
/** The message the "New" line stands above. */
const divider = () => (list.showUnreadDivider ? list.groupedPosts[list.firstUnreadIndex].post.id : undefined);

const open = async () => {
  const view = renderWithQueryClient(<MattermostChannelView channelId="c1" />, { queryClient: client });
  await wait(100);
  return view;
};

describe("reading a channel", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-22T18:00:00Z") });
    // A browser keeps 32 bits of a delay, so a very negative one becomes days.
    const later = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", (run: () => void, ms = 0) => later(run, ms | 0));
    // The app's own rules for reading again, which decide what a second visit shows.
    client = makeQueryClient();
    server = { posts: [post(1), post(2), post(3)], last_viewed_at: 1, viewFails: false, isDown: false };
    address = "";
    calls = [];
    listsDrawn = 0;
    hidden = false;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (server.isDown) throw new TypeError("Failed to fetch");
        if (url.endsWith("/view")) {
          if (!server.viewFails) server.last_viewed_at = server.posts.at(-1)?.create_at ?? 0;
          return new Response(JSON.stringify({ ok: true }), { status: server.viewFails ? 500 : 200 });
        }
        return new Response(
          JSON.stringify(
            url.endsWith("/posts")
              ? {
                  posts: server.posts,
                  users: {},
                  channel: { id: "c1", type: "D" },
                  member: { user_id: "me", last_viewed_at: server.last_viewed_at }
                }
              : { posts: [], channels: [] }
          )
        );
      })
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("is told to the server once, when the newest message is on screen", async () => {
    await open();
    expect(views()).toBe(0);
    await scroll(true);
    expect(views()).toBe(1);
    // Nothing new, however often the view draws again.
    for (let i = 0; i < 3; i++) {
      await wait(5000);
      await scroll(true);
      await switchTab(true);
      await switchTab(false);
    }
    expect(views()).toBe(1);
    // Once to open the channel, once after the mark.
    expect(count("GET /api/mattermost/channels/c1/posts")).toBe(2);
  });

  it("does not happen while the list is still being laid out", async () => {
    await open();
    // What the list reports on every opening, before it has scrolled to where it starts.
    await scroll(true, 150);
    await scroll(false, 5000);
    expect(views()).toBe(0);
    expect(screen.getByText("2 new")).toBeTruthy();
  });

  it("does not happen in a tab in the background", async () => {
    await open();
    await scroll(true);
    await switchTab(true);
    await wait(5000);
    await arrive(post(4));
    await wait(5000);
    expect(views()).toBe(1);
    await switchTab(false);
    expect(views()).toBe(2);
  });

  it("does not happen above the newest message", async () => {
    await open();
    await scroll(true);
    await scroll(false);
    await wait(5000);
    await arrive(post(4), post(5, "me"), post(6));
    await wait(5000);
    expect(views()).toBe(1);
    // Their own message is nothing new to them.
    expect(screen.getByText("2 new")).toBeTruthy();
    await scroll(true);
    expect(views()).toBe(2);
    await scroll(false);
    expect(screen.queryByText(/new$/)).toBeNull();
  });

  it("is told every few seconds at most while messages keep coming", async () => {
    await open();
    await scroll(true);
    for (let at = 4; at < 8; at++) await arrive(post(at));
    expect(views()).toBe(1);
    await wait(4000);
    expect(views()).toBe(2);
    await wait(20_000);
    expect(views()).toBe(2);
  });

  it.each([
    ["leaves the channel", async (view: Awaited<ReturnType<typeof open>>) => view.unmount()],
    ["goes to another tab", () => switchTab(true)]
  ])("is told at once when the reader %s", async (_name, leave) => {
    const view = await open();
    await scroll(true);
    await arrive(post(4));
    expect(views()).toBe(1);
    await leave(view);
    await wait(1);
    expect(views()).toBe(2);
  });

  it("also counts for a channel without messages", async () => {
    server.posts = [];
    await open();
    await wait(1100);
    expect(views()).toBe(1);
  });

  it("is told again at the next occasion when that failed, not in a loop", async () => {
    server.viewFails = true;
    await open();
    await scroll(true);
    await wait(30_000);
    expect(views()).toBe(1);
    server.viewFails = false;
    await arrive(post(4));
    expect(views()).toBe(2);
  });

  it("keeps the New line where the last visit ended", async () => {
    await open();
    expect(divider()).toBe("p2");
    await scroll(true);
    await arrive(post(4));
    await wait(5000);
    expect(divider()).toBe("p2");
  });

  it("draws no New line for messages that arrive while reading", async () => {
    server.last_viewed_at = 3;
    await open();
    await scroll(true);
    await arrive(post(4));
    expect(divider()).toBeUndefined();
  });

  it("opens at the first unread message, a channel never opened before at the newest one", async () => {
    const view = await open();
    expect(list.initialScrollIndex).toBe(0);
    view.unmount();
    client.clear();
    server.last_viewed_at = 0;
    await open();
    expect(list.initialScrollIndex).toBeUndefined();
    expect(divider()).toBeUndefined();
  });

  describe("on the next visit", () => {
    beforeEach(async () => {
      const view = await open();
      await scroll(true);
      view.unmount();
      // No channel is open now, so this one reaches nobody.
      server.posts = [...server.posts, post(4)];
      calls = [];
      listsDrawn = 0;
    });

    it("shows what came meanwhile, and starts there", async () => {
      await open();
      expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
      expect(divider()).toBe("p4");
      // Drawn at once with what was left from the last visit, and again at the New line.
      expect(list.initialScrollIndex).toBe(2);
      expect(listsDrawn).toBe(2);
      await scroll(true, 6000);
      expect(views()).toBe(1);
      expect(divider()).toBe("p4");
      expect(listsDrawn).toBe(2);
    });

    it("stays where it is when nothing is new", async () => {
      server.posts = server.posts.slice(0, 3);
      await open();
      expect(count("GET /api/mattermost/channels/c1/posts")).toBe(1);
      expect(divider()).toBeUndefined();
      expect(listsDrawn).toBe(1);
    });

    it("stays at the message a link leads to", async () => {
      address = "post=p1";
      await open();
      expect(shown()).toContain("p4");
      expect(listsDrawn).toBe(1);
    });

    it("does not count as read what could not be loaded", async () => {
      server.isDown = true;
      await open();
      expect(shown()).toEqual(["p1", "p2", "p3"]);
      await scroll(true, 20_000);
      expect(views()).toBe(0);
    });
  });

  it("shows a message that was sent before the websocket was up", async () => {
    await open();
    server.posts = [...server.posts, post(4)];
    // The server counts everything up to the mark as read, also what never came here.
    await scroll(true);
    expect(server.last_viewed_at).toBe(4);
    expect(shown()).toContain("p4");
  });
});
