import {
  useEffect,
  useImperativeHandle,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type UIEvent,
  type WheelEvent
} from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import type { VirtuosoHandle, VirtuosoProps } from "react-virtuoso";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MattermostChannelView } from "@/features/chat/mattermost-channel-view";
import { isMembershipError, type MattermostPost } from "@/features/chat/mattermost-api";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";

// Scrolling needs a real browser: the tests report where the list stands.
let list: VirtuosoProps<unknown, unknown>;
/** What the list is scrolled in: 100 px a row. */
let scroller: HTMLElement;
/** The height of the part on screen, and of what has been drawn later in the rows, such as an image. */
let room: number;
let extra: number;
/** Tells that there is more or less room. */
let roomChanged: () => void;
const end = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
let listsDrawn: number;
/** The messages it was told to go to, and how. */
let ledTo: [string | undefined, string | undefined][];
let startReported: number | undefined;
vi.mock("react-virtuoso", () => ({
  Virtuoso: ({
    ref,
    ...props
  }: typeof list & { ref: Ref<Pick<VirtuosoHandle, "scrollTo" | "scrollToIndex">> }) => {
    list = props;
    const { firstItemIndex, data, itemContent, components, initialTopMostItemIndex } = props;
    const Header = components?.Header as (() => ReactNode) | undefined;
    const scrollerRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({
      scrollTo: () => {},
      scrollToIndex: (to) => {
        if (typeof to === "number") return;
        const isEnd = to.index === "LAST" && to.align === "end";
        scroller.scrollTop = isEnd ? end() : 500;
        ledTo.push([shown().at(isEnd ? -1 : (to.index as number)), to.behavior]);
      }
    }));
    useEffect(() => {
      listsDrawn++;
      scroller = scrollerRef.current!;
      let top = 500;
      Object.defineProperties(scroller, {
        clientHeight: { get: () => room },
        scrollHeight: {
          get: () => 1700 + 100 * scroller.querySelectorAll("[data-row]").length + extra
        },
        // A browser does not scroll beyond the end, and moves up when the rows get lower.
        scrollTop: { get: () => (top = Math.min(top, end())), set: (to) => (top = to) }
      });
      if (initialTopMostItemIndex === data!.length - 1) scroller.scrollTop = end();
      list.scrollerRef?.(scroller);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
      <div ref={scrollerRef}>
        {Header && <Header />}
        {data?.map((row, index) => (
          <div key={index} data-row data-known-size={0}>
            {itemContent?.(firstItemIndex! + index, row, undefined)}
          </div>
        ))}
      </div>
    );
  }
}));
vi.mock("@/features/chat/components/channel-header", () => ({ ChannelHeader: () => null }));
vi.mock("@/features/chat/components/message-input", () => ({ MessageInput: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(address),
  usePathname: () => "/chats/c1"
}));

const post = (create_at: number, user_id = "bob", type = "") =>
  ({
    id: `p${create_at}`,
    create_at,
    user_id,
    message: `m${create_at}`,
    channel_id: "c1",
    type
  }) as MattermostPost;
const joined = (create_at: number) => post(create_at, "bob", "system_add_to_channel");

let server: {
  posts: MattermostPost[];
  last_viewed_at: number;
  viewFails: boolean;
  readsFail: boolean;
  /** The viewer is not in the channel. */
  refuses: (url: string) => boolean;
  isDown: boolean;
  pageSize: number;
  /** How long an answer is under way. What happens meanwhile is not in it. */
  takes: number;
  connectsAfter: number;
};
let socket: FakeSocket;
let address: string;
let calls: string[];
let client: QueryClient;
let hidden: boolean;

class FakeSocket {
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  onmessage?: (event: { data: string }) => void;
  constructor() {
    socket = this;
    setTimeout(() => {
      this.onopen?.();
      this.push({ event: "hello" });
    }, server.connectsAfter);
  }
  push(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  send() {
    this.push({ data: { text: "pong" } });
  }
  close() {}
}

const views = () => calls.filter((call) => call === "POST /api/mattermost/channels/c1/view").length;
/** Each read of the messages: "newest", or the message it asked for older ones than. */
const reads = () =>
  calls.flatMap((call) => {
    const [isRead, before] =
      call.match(/^GET .*\/c1\/posts(?:\?(?:before=(.*)|per_page=\d+))?$/) ?? [];
    return isRead ? [before ?? "newest"] : [];
  });
const wait = async (ms: number) => {
  let isOver = false;
  setTimeout(() => (isOver = true), ms + 2);
  // One timer at a time, as act() draws when it ends: what is drawn can start the next one, or stop it.
  while (!isOver) await act(async () => void (await vi.advanceTimersToNextTimerAsync()));
};

const event = async (name: string, data: object) => {
  await act(async () => socket.push({ event: name, data, broadcast: { channel_id: "c1" } }));
  await wait(10);
};
const arrive = async (...posts: MattermostPost[]) => {
  for (const post of posts) {
    server.posts = [...server.posts, post];
    await event("posted", { post: JSON.stringify(post) });
  }
};
const readAgain = () =>
  act(async () => void client.invalidateQueries({ queryKey: ["mattermost-posts-infinite", "c1"] }));
const isAtEnd = () => end() - scroller.scrollTop <= list.atBottomThreshold!;
/** The list hears that it has been scrolled, by whomever. */
const hearOfScroll = () =>
  act(async () => {
    list.onScroll?.({ currentTarget: scroller } as unknown as UIEvent<HTMLDivElement>);
    list.atBottomStateChange?.(isAtEnd());
  });
const turnWheel = (deltaY: number, more?: { target?: Element; ctrlKey?: boolean }) =>
  list.onWheel?.({
    currentTarget: scroller,
    target: scroller,
    deltaY,
    ...more
  } as unknown as WheelEvent<HTMLDivElement>);
const pressEnd = (target: Element) => {
  const preventDefault = vi.fn();
  list.onKeyDown?.({
    key: "End",
    currentTarget: scroller,
    target,
    preventDefault
  } as unknown as KeyboardEvent<HTMLDivElement>);
  return preventDefault.mock.calls.length > 0;
};
/** The reader stops so far above the end of the list. */
const stopAbove = async (px: number, ms = 1100) => {
  scroller.scrollTop = end() - px;
  await hearOfScroll();
  await wait(ms);
};
const scroll = (atBottom: boolean, ms?: number) => stopAbove(atBottom ? 0 : 1000, ms);
/** The list has measured its rows, or they have another height than it knows, or it has not drawn them. */
const measure = (isMeasured?: boolean) =>
  act(async () => {
    scroller.querySelectorAll<HTMLElement>("[data-row]").forEach((row) => {
      if (isMeasured === undefined) delete row.dataset.knownSize;
      else row.dataset.knownSize = isMeasured ? "0" : "100";
    });
  });
/** A row gets higher. The list knows it a little later. */
const grow = async () => {
  await measure(false);
  extra += 300;
  await measure(true);
  await act(async () => list.atBottomStateChange?.(isAtEnd()));
};
const switchTab = async (away: boolean) => {
  hidden = away;
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await wait(1100);
};
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-post-id]")];
const shown = () => rows().map((row) => row.dataset.postId);
/** The message the "New" line stands above. */
const divider = () => rows().find((row) => within(row).queryByText("New"))?.dataset.postId;
/** The list keeps a row in place by its number. */
const numbers = () =>
  Object.fromEntries(shown().map((id, index) => [id, list.firstItemIndex! + index]));

const open = async (ms = 100) => {
  const view = renderWithQueryClient(<MattermostChannelView channelId="c1" />, {
    queryClient: client
  });
  await wait(ms);
  return view;
};
/** The list says which rows it draws, by their numbers. */
const draw = (startIndex: number, endIndex = startIndex) =>
  act(async () => list.rangeChanged?.({ startIndex, endIndex }));
const reachStart = async (ms = 100) => {
  const start = list.firstItemIndex!;
  // This it says only once for each number.
  if (startReported !== start) await act(async () => list.startReached?.((startReported = start)));
  await draw(start);
  await wait(ms);
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T18:00:00Z") });
  // A browser keeps 32 bits of a delay, so a very negative one becomes days.
  const later = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms = 0) => later(run, ms | 0));
  // The app's own rules for reading again, which decide what a second visit shows.
  client = makeQueryClient();
  server = {
    posts: [post(1), post(2), post(3)],
    last_viewed_at: 1,
    viewFails: false,
    readsFail: false,
    refuses: () => false,
    isDown: false,
    pageSize: 40,
    takes: 0,
    connectsAfter: 0
  };
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(onChange: () => void) {
        roomChanged = onChange;
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
  address = "";
  calls = [];
  listsDrawn = 0;
  room = 600;
  extra = 0;
  ledTo = [];
  startReported = undefined;
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() =>
    hidden ? "hidden" : "visible"
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (server.isDown || (server.readsFail && url.includes("/c1/posts")))
        throw new TypeError("Failed to fetch");
      if (url.endsWith("/view")) {
        if (!server.viewFails) server.last_viewed_at = server.posts.at(-1)?.create_at ?? 0;
        return new Response(JSON.stringify({ ok: true }), { status: server.viewFails ? 500 : 200 });
      }
      if (!url.includes("/c1/posts"))
        return new Response(JSON.stringify({ posts: [], channels: [] }));
      if (server.refuses(url))
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      const params = new URL(url, "https://ecency.com").searchParams;
      const at = (name: string) => server.posts.findIndex(({ id }) => id === params.get(name));
      const older = params.has("before") ? server.posts.slice(0, at("before")) : server.posts;
      const pageSize = Number(params.get("per_page") ?? server.pageSize);
      const answer = JSON.stringify({
        posts: params.has("around")
          ? server.posts.slice(at("around") - 1, at("around") + 2)
          : older.slice(-pageSize),
        hasMore: older.length > pageSize,
        users: {},
        channel: { id: "c1", type: "D" },
        member: { user_id: "me", last_viewed_at: server.last_viewed_at }
      });
      await new Promise((done) => setTimeout(done, server.takes));
      return new Response(answer);
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("reading a channel", () => {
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
    // On opening and when the websocket is up. The mark needs no read.
    expect(reads()).toEqual(["newest", "newest"]);
  });

  it("does not happen while the list is still being laid out", async () => {
    await open();
    // What the list reports on every opening, before it has scrolled to where it starts.
    await scroll(true, 150);
    await scroll(false, 5000);
    expect(views()).toBe(0);
    expect(screen.getByText("2 new")).toBeTruthy();
  });

  it("does not happen while the newest message is just below the edge", async () => {
    await open();
    await stopAbove(60, 5000);
    expect(views()).toBe(0);
    expect(screen.getByText("2 new")).toBeTruthy();
    await stopAbove(0);
    expect(views()).toBe(1);
  });

  it("does not follow new messages before the reader has got to the newest one", async () => {
    await open();
    await scroll(true, 150);
    await arrive(post(4));
    expect(isAtEnd()).toBe(false);
    await scroll(true);
    await arrive(post(5));
    expect(isAtEnd()).toBe(true);
    await scroll(false);
    await arrive(post(6));
    expect(isAtEnd()).toBe(false);
  });

  it("follows new messages from the start when nothing is unread", async () => {
    server.last_viewed_at = 3;
    await open();
    await arrive(post(4));
    expect(isAtEnd()).toBe(true);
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

  it("takes its second again after each look away", async () => {
    await open();
    await scroll(true);
    expect(views()).toBe(1);
    const look = async (away: boolean) => {
      hidden = away;
      await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
      await wait(200);
    };
    await look(true);
    await arrive(post(4));
    await look(false);
    await look(true);
    await wait(5000);
    expect(views()).toBe(1);
    await look(false);
    await wait(5000);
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

  it("is followed by a read while the websocket is down: a message it counts may not have come here", async () => {
    await open();
    await act(async () => socket.onclose?.({ code: 1006 }));
    calls = [];
    server.posts = [...server.posts, post(4)];
    await scroll(true);
    expect(server.last_viewed_at).toBe(4);
    expect(shown()).toContain("p4");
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
    expect(list.initialTopMostItemIndex).toBe(0);
    view.unmount();
    client.clear();
    server.last_viewed_at = 0;
    await open();
    expect(list.initialTopMostItemIndex).toBe(2);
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
      server.takes = 500;
    });

    it("shows what came meanwhile, and starts there", async () => {
      await open(600);
      expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
      expect(divider()).toBe("p4");
      // Drawn at once with what was left from the last visit, and again at the New line.
      expect(list.initialTopMostItemIndex).toBe(2);
      expect(listsDrawn).toBe(2);
      await scroll(true, 6000);
      expect(views()).toBe(1);
      expect(divider()).toBe("p4");
      expect(listsDrawn).toBe(2);
    });

    it("stays where it is when nothing is new", async () => {
      server.posts = server.posts.slice(0, 3);
      await open(1200);
      expect(reads()).toEqual(["newest", "newest"]);
      expect(divider()).toBeUndefined();
      expect(listsDrawn).toBe(1);
    });

    it("stays at the message a link leads to", async () => {
      address = "post=p1";
      await open(600);
      expect(shown()).toContain("p4");
      expect(listsDrawn).toBe(1);
    });

    it("stays where the reader has scrolled to meanwhile", async () => {
      await open();
      await scroll(false, 600);
      expect(shown()).toContain("p4");
      expect(divider()).toBe("p4");
      expect(listsDrawn).toBe(1);
      expect(screen.getByText("1 new")).toBeTruthy();
    });

    it("shows the new messages before it asks for older ones", async () => {
      server.pageSize = 2;
      (await open(2000)).unmount();
      server.posts = [...server.posts, post(5)];
      calls = [];
      await open();
      await reachStart(450);
      expect(shown()).toEqual(["p4", "p5"]);
      // Drawn again by now, and both rows fit on the screen.
      await reachStart(2000);
      expect(shown()).toEqual(["p2", "p3", "p4", "p5"]);
      expect(reads()).toEqual(["newest", "newest", "p4"]);
    });

    it("does not count as read what could not be loaded, and tries again", async () => {
      server.isDown = true;
      await open();
      expect(shown()).toEqual(["p1", "p2", "p3"]);
      await scroll(true, 20_000);
      expect(views()).toBe(0);
      server.isDown = false;
      await arrive(post(5));
      await wait(130_000);
      expect(shown()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
      expect(views()).toBe(1);
    });
  });

  it.each([
    ["with the newest page only", 100, ["p1", "p2", "p3"]],
    ["so too when an older page was still under way", 0, ["p2", "p3"]]
  ])("starts the next visit %s", async (_name, stay, seen) => {
    server.pageSize = 1;
    const view = await open();
    await reachStart();
    server.takes = 80;
    await reachStart(stay);
    expect(shown()).toEqual(seen);
    view.unmount();
    calls = [];
    await open(200);
    expect(shown()).toEqual(["p3"]);
    expect(reads()).toEqual(["newest", "newest"]);
  });
});

describe("a message that was sent while the websocket was not up, when the read after that failed", () => {
  const miss = () => {
    server.posts = [...server.posts, post(4)];
    server.readsFail = true;
  };

  beforeEach(() => void (server.connectsAfter = 500));

  it.each([
    [
      "on opening",
      async () => {
        await open(200);
        miss();
      }
    ],
    [
      "on opening, with the first page still on its way when it came up",
      async () => {
        server.takes = 600;
        await open(200);
        miss();
      }
    ],
    [
      "on opening, with the first page asked for in the same millisecond",
      async () => {
        server.connectsAfter = 0;
        server.takes = 600;
        await open(0);
        miss();
      }
    ],
    [
      "in between",
      async () => {
        await open(1000);
        await act(async () => socket.onclose?.({ code: 1006 }));
        miss();
      }
    ]
  ])("is shown some time later: %s", async (_name, start) => {
    await start();
    await wait(30_000);
    expect(shown()).toEqual(["p1", "p2", "p3"]);
    server.readsFail = false;
    // The longest pause between two tries while the server fails.
    await wait(10 * 60_000);
    expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("is shown when it counts as read", async () => {
    await open(200);
    miss();
    await wait(30_000);
    server.readsFail = false;
    await scroll(true);
    expect(server.last_viewed_at).toBe(4);
    expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
  });
});

describe("a message that comes while the list is being read", () => {
  beforeEach(() => {
    server.takes = 500;
  });

  it.each([
    ["before the websocket is up", 200, 100],
    ["before that, with the first page still on its way", 200, 400]
  ])("is shown when it was sent %s", async (_name, sentAt, connectsAfter) => {
    server.connectsAfter = connectsAfter + sentAt;
    await open(sentAt);
    server.posts = [...server.posts, post(4)];
    await wait(2000);
    expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("is shown with the first page, which does not have it", async () => {
    await open(200);
    await arrive(post(4));
    server.isDown = true;
    await wait(1000);
    expect(shown()).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it.each([
    ["the list is read again", readAgain],
    ["an older page comes", () => reachStart(0)]
  ])("stays when %s", async (_name, read) => {
    server.pageSize = 3;
    server.posts = [post(0), ...server.posts];
    await open(2000);
    await read();
    await arrive(post(4), post(5));
    await event("post_edited", { post: JSON.stringify({ ...post(4), message: "edited" }) });
    await event("post_deleted", { post_id: "p2" });
    await wait(600);
    expect(shown().slice(-3)).toEqual(["p3", "p4", "p5"]);
    expect(shown()).not.toContain("p2");
    expect(screen.getByText("edited")).toBeTruthy();
  });
});

describe("the rows of the list", () => {
  it("keep their place when a message comes in below them, and when older ones come above", async () => {
    server.pageSize = 2;
    await open();
    const before = numbers();
    await arrive(post(4), post(5));
    expect(numbers()).toEqual({ ...before, p4: before.p3 + 1, p5: before.p3 + 2 });
    await reachStart();
    expect(numbers()).toEqual({
      p1: before.p2 - 1,
      ...before,
      p4: before.p3 + 1,
      p5: before.p3 + 2
    });
  });

  it("keep their place when the oldest ones go", async () => {
    server.pageSize = 2;
    await open();
    const before = numbers();
    server.posts = [...server.posts, post(4)];
    await readAgain();
    await wait(100);
    expect(numbers()).toEqual({ p3: before.p3, p4: before.p3 + 1 });
    await event("post_deleted", { post_id: "p3" });
    expect(numbers()).toEqual({ p4: before.p3 + 1 });
  });

  it("keep their place when the list was at its end only while it opened", async () => {
    server.posts = [1, 2, 3, 4, 5, 6].map((n) => post(n));
    server.pageSize = 6;
    await open();
    await measure();
    await act(async () => list.atBottomStateChange?.(true));
    await act(async () => list.atBottomStateChange?.(false));
    await draw(list.firstItemIndex! + 3);
    const { p4 } = numbers();
    server.posts = [...server.posts, post(7), post(8)];
    await readAgain();
    await wait(10);
    expect(shown()).toEqual(["p3", "p4", "p5", "p6", "p7", "p8"]);
    expect(numbers().p4).toBe(p4);
  });

  it("do not go at the start with each read when new ones have come", async () => {
    server.posts = Array.from({ length: 60 }, (_, n) => post(n + 1));
    server.last_viewed_at = 40;
    const view = await open();
    expect(shown()).toHaveLength(40);
    await arrive(post(61), post(62));
    await readAgain();
    await wait(10);
    expect(shown()).toHaveLength(42);
    expect(shown()[0]).toBe("p21");
    expect(calls.at(-1)).toContain("per_page=42");
    // The next visit starts with one page again.
    view.unmount();
    calls = [];
    await open();
    expect(calls.filter((call) => call.includes("per_page"))).toEqual([]);
    expect(shown()).toHaveLength(40);
  });

  it("have no margin, which the list would not count", async () => {
    await open();
    expect(rows().map((row) => row.className.match(/(^|:| )-?m[tby]?-/)?.[0])).toEqual([
      undefined,
      undefined,
      undefined
    ]);
  });

  it("keep their place when an older page adds people to those who joined in the first one", async () => {
    server.pageSize = 2;
    server.posts = [post(1), ...[2, 3, 4].map(joined)];
    await open();
    const before = list.firstItemIndex!;
    await reachStart();
    expect(shown()).toEqual(["p1"]);
    expect(screen.getByText("3 people joined")).toBeTruthy();
    expect(list.firstItemIndex).toBe(before - 1);
  });

  it.each([
    ["above", "p4", { p1: 1, p3: 2, p4: 3 }],
    ["below", "p1", { p1: 0, p3: 1, p4: 2 }]
  ])("keep their place on screen when one %s it goes", async (_name, onScreen, places) => {
    server.posts = [1, 2, 3, 4].map((at) => post(at));
    await open();
    const before = numbers();
    await draw(before[onScreen]);
    await event("post_deleted", { post_id: "p2" });
    expect(numbers()).toEqual(
      Object.fromEntries(Object.entries(places).map(([id, at]) => [id, before.p1 + at]))
    );
  });
});

describe("a reader at the newest message", () => {
  it("sees what a read of the list brings: it takes the place of what goes", async () => {
    server.pageSize = 3;
    await open();
    await scroll(true);
    const { p1, p2, p3 } = numbers();
    server.posts = [...server.posts, post(4)];
    await readAgain();
    await wait(100);
    expect(numbers()).toEqual({ p2: p1, p3: p2, p4: p3 });
    // One that comes live goes below them instead, and the list follows.
    await arrive(post(5));
    expect(numbers()).toEqual({ p2: p1, p3: p2, p4: p3, p5: p3 + 1 });
    expect(isAtEnd()).toBe(true);
  });

  it("has the rows stay in place when older ones come above", async () => {
    server.pageSize = 2;
    await open();
    await scroll(true);
    const before = numbers();
    await reachStart();
    expect(numbers()).toEqual({ p1: before.p2 - 1, ...before });
  });

  it("stays there when a row gets higher", async () => {
    await open();
    await scroll(true);
    turnWheel(120);
    await grow();
    expect(isAtEnd()).toBe(true);
  });

  it("stays there when there is less room, as for a higher text field", async () => {
    await open();
    await scroll(true);
    room -= 100;
    await act(async () => roomChanged());
    expect(isAtEnd()).toBe(true);
  });

  it.each([
    ["", () => {}],
    [" and the wheel was turned", () => turnWheel(-120)]
  ])("goes on there when there is more than fits the screen%s", async (_and, turn) => {
    room = 3000;
    await open();
    // Nothing to scroll: this is all the list says.
    await act(async () => list.atBottomStateChange?.(true));
    turn();
    await wait(1100);
    extra = 1500;
    await arrive(post(4));
    expect(end()).toBeGreaterThan(0);
    expect(isAtEnd()).toBe(true);
  });

  it("stays there when the list hears late, on a slow device, that it has been scrolled there", async () => {
    server.last_viewed_at = 3;
    await open();
    await measure(false);
    extra = 300;
    await hearOfScroll();
    await measure(true);
    expect(isAtEnd()).toBe(true);
  });

  it("is brought back there when the list has measured its rows, not before", async () => {
    await open();
    await scroll(true);
    await measure(false);
    // It makes up for rows that are lower than it knew.
    scroller.scrollTop -= 100;
    await hearOfScroll();
    const { scrollTop } = scroller;
    await arrive(post(4));
    expect(scroller.scrollTop).toBe(scrollTop);
    await measure(true);
    expect(isAtEnd()).toBe(true);
  });

  it("stays there when the list makes room for rows it does not draw", async () => {
    await open();
    await scroll(true);
    await act(async () => {
      extra = 300;
      (scroller.firstElementChild as HTMLElement).style.paddingTop = "300px";
    });
    expect(isAtEnd()).toBe(true);
  });

  it("stays there from the moment they have come down to it", async () => {
    await open();
    await stopAbove(1000, 0);
    await stopAbove(0, 0);
    await arrive(post(4));
    expect(isAtEnd()).toBe(true);
  });

  it("stays there when a single turn of the wheel has brought them there", async () => {
    await open();
    // On a slow device: all it has heard of its place was while it measured its rows.
    await measure(false);
    await stopAbove(1000, 0);
    await measure(true);
    // The browser has moved it already when it hears of the wheel.
    scroller.scrollTop = end();
    turnWheel(1000);
    await hearOfScroll();
    await arrive(post(4));
    expect(isAtEnd()).toBe(true);
  });

  it("is told of what comes before they have been there for long enough", async () => {
    await open();
    await scroll(true, 300);
    // The first unread one stays on screen.
    const { scrollTop } = scroller;
    await arrive(post(4), post(5));
    expect(scroller.scrollTop).toBe(scrollTop);
    await stopAbove(80, 5000);
    expect(views()).toBe(0);
    expect(screen.getByText("4 new")).toBeTruthy();
  });

  it.each([
    ["in a window that a message has opened", () => ({ target: document.body })],
    ["to zoom", () => ({ ctrlKey: true })]
  ])("stays there when the wheel is turned %s", async (_what, more) => {
    await open();
    await scroll(true);
    turnWheel(-120, more());
    await arrive(post(4));
    expect(isAtEnd()).toBe(true);
  });

  it("gets there with the End key, also from a button in a message", async () => {
    await open();
    for (const target of [scroller, within(scroller).getAllByRole("button")[0]]) {
      await scroll(false);
      expect(pressEnd(target)).toBe(true);
      expect(isAtEnd()).toBe(true);
    }
  });

  it("does not get there with the End key in a text field or in a window that a message has opened", async () => {
    await open();
    await scroll(false);
    const field = scroller.appendChild(document.createElement("textarea"));
    for (const target of [field, document.body]) expect(pressEnd(target)).toBe(false);
    expect(isAtEnd()).toBe(false);
  });

  it("gets there with the button", async () => {
    await open();
    await scroll(false);
    fireEvent.click(screen.getByRole("button", { name: "Scroll to bottom" }));
    expect(isAtEnd()).toBe(true);
  });
});

describe("the list does not move by itself", () => {
  let before: number;
  afterEach(() => expect(scroller.scrollTop).toBe(before));

  it("when what is on screen counts as read", async () => {
    await open();
    await stopAbove(8, 0);
    before = scroller.scrollTop;
    await wait(5000);
    expect(views()).toBe(1);
  });

  it("when a row gets higher before the first unread message has been read", async () => {
    await open();
    await scroll(true, 300);
    before = scroller.scrollTop;
    await grow();
  });

  it("when it was above its end only while it measured its rows after it was opened", async () => {
    await open();
    await measure(false);
    await stopAbove(200, 0);
    await measure(true);
    await scroll(true, 300);
    before = scroller.scrollTop;
    await grow();
  });

  it.each([
    ["nothing has been drawn yet", undefined],
    ["the rows are not measured yet", false]
  ])("when the wheel is turned while %s", async (_when, isMeasured) => {
    await open();
    const { scrollTop } = scroller;
    // All it says of its place while it opens.
    await measure(isMeasured);
    await act(async () => list.atBottomStateChange?.(true));
    scroller.scrollTop = end();
    turnWheel(100);
    scroller.scrollTop = scrollTop;
    before = scrollTop;
    await measure(true);
    await grow();
  });

  it("when the reader goes one row up after a new one came", async () => {
    await open();
    await scroll(true);
    await arrive(post(4));
    await hearOfScroll();
    await stopAbove(100);
    before = scroller.scrollTop;
    await grow();
  });

  it("when the reader turns the wheel up while the list measures a new row", async () => {
    await open();
    await scroll(true);
    await measure(false);
    turnWheel(-120);
    scroller.scrollTop -= 100;
    await hearOfScroll();
    before = scroller.scrollTop;
    await measure(true);
  });

  it("when the reader is a little above the newest message", async () => {
    await open();
    await scroll(true);
    await stopAbove(60);
    before = scroller.scrollTop;
    await grow();
    await arrive(post(4));
    await readAgain();
    await wait(5000);
    expect(screen.getByText("1 new")).toBeTruthy();
  });
});

describe("older messages", () => {
  beforeEach(() => {
    server.pageSize = 1;
    server.posts = [1, 2, 3, 4, 5].map((at) => post(at));
  });

  it("come one page each time the start of the list is reached", async () => {
    await open();
    await reachStart(5000);
    expect(shown()).toEqual(["p4", "p5"]);
    await arrive(post(6));
    await wait(5000);
    expect(shown()).toEqual(["p4", "p5", "p6"]);
    await reachStart(5000);
    expect(shown()).toEqual(["p3", "p4", "p5", "p6"]);
  });

  it("are asked for again when another read has taken their place", async () => {
    await open();
    server.takes = 500;
    await reachStart();
    await readAgain();
    await wait(2000);
    expect(shown()).toEqual(["p4", "p5"]);
  });

  it("are asked for again after a failure with the next read that works, not in a loop", async () => {
    await open();
    server.isDown = true;
    await reachStart(20_000);
    const asked = calls.length;
    await wait(20_000);
    expect(calls.length).toBe(asked);
    server.isDown = false;
    await readAgain();
    await wait(200);
    expect(shown()).toEqual(["p4", "p5"]);
  });

  it("are asked for again when the reader comes back to the start after a failure", async () => {
    await open();
    server.isDown = true;
    await reachStart(20_000);
    server.isDown = false;
    await draw(list.firstItemIndex! + 1);
    await reachStart();
    expect(shown()).toEqual(["p4", "p5"]);
  });

  it("have a line that keeps its room, so that nothing moves when they come", async () => {
    const line = () =>
      screen
        .queryByText("Loading older messages...")
        ?.parentElement?.className.includes("invisible");
    server.posts = server.posts.slice(-2);
    server.takes = 500;
    const view = await open(2000);
    expect(line()).toBe(true);
    await reachStart(300);
    expect(line()).toBe(false);
    // All of them are here now.
    await wait(500);
    expect(shown()).toEqual(["p4", "p5"]);
    expect(line()).toBe(true);
    await readAgain();
    await wait(100);
    expect(line()).toBe(true);
    await wait(2000);
    view.unmount();
    client.clear();
    server.posts = server.posts.slice(-1);
    await open(2000);
    expect(line()).toBeUndefined();
  });

  it("are announced while a read has to end before they are asked for", async () => {
    await open();
    server.takes = 500;
    await readAgain();
    await reachStart(300);
    expect(reads().at(-1)).toBe("newest");
    expect(screen.getByText("Loading older messages...").parentElement?.className).not.toContain(
      "invisible"
    );
  });

  it("are asked for until some come above the message a link has led to", async () => {
    server.posts = [1, 2, 3, 4, 5, 6, 7].map((at) => post(at));
    address = "post=p4";
    await open(2000);
    expect(shown()).toEqual(["p3", "p4", "p5", "p7"]);
    await reachStart(3000);
    expect(shown()).toEqual(["p2", "p3", "p4", "p5", "p6", "p7"]);
  });

  it("are asked for five pages at a time where they do not come above the first row", async () => {
    server.posts = Array.from({ length: 30 }, (_, at) => post(at + 1));
    address = "post=p5";
    await open(2000);
    calls = [];
    await reachStart(30_000);
    expect(reads()).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "g.load-more" }));
    await wait(30_000);
    expect(reads()).toHaveLength(10);
    // Down and up again.
    await draw(list.firstItemIndex! + 1);
    expect(screen.queryByRole("button", { name: "g.load-more" })).toBeNull();
    await reachStart(20_000);
    expect(reads()).toHaveLength(15);
  });

  it("are asked for until some come above the people who joined", async () => {
    server.posts = [post(1), post(2), ...[3, 4, 5, 6].map(joined)];
    await open();
    await reachStart(3000);
    expect(shown()).toEqual(["p2"]);
    expect(screen.getByText("4 people joined")).toBeTruthy();
  });
});

describe("a first read that has failed when the websocket is up", () => {
  it("is done again", async () => {
    server.readsFail = true;
    // Once, and three tries after it.
    await open(7500);
    server.readsFail = false;
    await wait(2000);
    expect(shown()).toEqual(["p1", "p2", "p3"]);
  });

  it("does not ask to join while requests are held back after too many of them", () => {
    expect(isMembershipError(new Error("Chat API paused for 404s after rate limiting"))).toBe(false);
    expect(isMembershipError(new Error("HTTP 404"))).toBe(true);
  });

  it("is not done again when the viewer is not in the channel", async () => {
    server.refuses = () => true;
    await open(30_000);
    expect(reads()).toHaveLength(4);
    expect(screen.getByText("chat.join-required")).toBeTruthy();
  });
});

describe("a link to a message", () => {
  beforeEach(() => {
    server.last_viewed_at = 9;
    server.pageSize = 3;
    server.posts = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((at) => post(at));
  });

  it("opens the list there when it is one of the newest", async () => {
    address = "post=p8";
    await open(2000);
    expect(list.initialTopMostItemIndex).toBe(1);
    // Again when the rows around it have been drawn: only then their heights are known.
    expect(ledTo).toEqual([
      ["p8", "auto"],
      ["p8", "auto"]
    ]);
  });

  it("leads there at once when it had to be loaded", async () => {
    address = "post=p3";
    await open(2000);
    expect(shown()).toEqual(["p2", "p3", "p4", "p7", "p8", "p9"]);
    expect(ledTo).toEqual([
      ["p3", "auto"],
      ["p3", "auto"]
    ]);
  });

  it("does not go to the end when the rows around it get higher, until its reader gets there", async () => {
    address = "post=p8";
    await open(2000);
    await grow();
    expect(isAtEnd()).toBe(false);
    await scroll(true);
    await grow();
    expect(isAtEnd()).toBe(true);
  });

  it("keeps it on screen when a row below it gets higher", async () => {
    address = "post=p8";
    await open(200);
    // It is one of the last, so the end is on screen too.
    await stopAbove(0, 0);
    const { scrollTop } = scroller;
    await grow();
    expect(scroller.scrollTop).toBe(scrollTop);
  });

  it("shows what happens to the messages around it", async () => {
    address = "post=p3";
    await open(2000);
    await event("post_edited", { post: JSON.stringify({ ...post(3), message: "edited" }) });
    expect(screen.getByText("edited")).toBeTruthy();
    await event("post_deleted", { post_id: "p4" });
    expect(shown()).toEqual(["p2", "p3", "p7", "p8", "p9"]);
  });

  it("lets its reader go to the newest message right after it opened", async () => {
    address = "post=p3";
    await open(100);
    while (!ledTo.length) await wait(5);
    await scroll(false, 0);
    fireEvent.click(screen.getByText(/Jump to latest/));
    await wait(1000);
    expect(ledTo.at(-1)).toEqual(["p9", "smooth"]);
  });

  it("does not take its reader back there when one of the messages around it changes", async () => {
    address = "post=p3";
    await open(2000);
    const led = ledTo.length;
    await event("post_edited", { post: JSON.stringify({ ...post(4), message: "edited" }) });
    await event("post_deleted", { post_id: "p2" });
    await wait(2000);
    expect(shown()).toEqual(["p3", "p4", "p7", "p8", "p9"]);
    expect(ledTo).toHaveLength(led);
  });

  it("shows what happened to the messages around it during their first read", async () => {
    address = "post=p3";
    server.takes = 500;
    // The newest are there, the second read is under way.
    await open(700);
    expect(calls.some((call) => call.includes("around"))).toBe(true);
    expect(shown()).toEqual(["p7", "p8", "p9"]);
    await event("post_edited", { post: JSON.stringify({ ...post(3), message: "edited" }) });
    await event("post_deleted", { post_id: "p4" });
    await wait(2000);
    expect(shown()).toEqual(["p2", "p3", "p7", "p8", "p9"]);
    expect(screen.getByText("edited")).toBeTruthy();
  });

  it("shows a message as the last read had it when it is one of the newest too", async () => {
    address = "post=p6";
    await open(2000);
    server.posts = server.posts.map((p) => (p.id === "p7" ? { ...p, message: "edited" } : p));
    await readAgain();
    await wait(100);
    expect(shown()).toEqual(["p5", "p6", "p7", "p8", "p9"]);
    expect(screen.getByText("edited")).toBeTruthy();
  });

  it("asks a viewer who is not in the channel to join it", async () => {
    address = "post=p3";
    server.refuses = (url) => url.includes("around");
    await open(10_000);
    expect(screen.getByText("chat.join-required")).toBeTruthy();
  });
});
