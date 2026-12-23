import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import axios, { type AxiosRequestConfig } from "axios";
import React from "react";
import * as uuid from "uuid";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import type { DeckGrid } from "@/app/decks/_components/types";

vi.mock("@/features/shared", () => ({
  error: vi.fn(),
  success: vi.fn(),
  ClickAwayListener: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: vi.fn()
}));
vi.mock("@ui/emoji-picker/lazy-emoji-picker", () => ({ EmojiPicker: () => null }));

import { DeckGridContext, DeckManager } from "@/app/decks/_components/deck-manager";
import { DeckToolbarManager } from "@/app/decks/_components/deck-toolbar/deck-toolbar-manager";
import { error } from "@/features/shared";
import { getAccessToken } from "@/utils";

type Ctx = React.ContextType<typeof DeckGridContext>;

const LOCAL_KEY = "ecency_d";

/** The deck routes of the private API: create answers with every deck, oldest first. */
class DecksServer {
  decks: Record<string, { _id: string; title: string; settings: { columns: any[] } }[]> = {};
  failing = new Set<string>();
  gate: Promise<void> | null = null;
  requests: { route: string; body: any }[] = [];
  private seq = 0;

  handle = async (url: string, body: any, { signal }: AxiosRequestConfig = {}) => {
    if (signal?.aborted) throw new Error("canceled");
    const route = url.split("/private-api/")[1];
    const username = String(body.code).split("token-of-")[1];
    this.requests.push({ route, body });
    if (this.gate) {
      const canceled = new Promise((_, reject) => signal?.addEventListener?.("abort", reject));
      await Promise.race([this.gate, canceled]);
    }
    if (this.failing.has(route)) {
      throw Object.assign(new Error("refused"), { response: { status: 401 } });
    }
    const own = (this.decks[username] ??= []);
    const at = own.findIndex((d) => d._id === body.id);
    if (route === "decks") return { data: [...own] };
    if (route === "decks-add") {
      own.push({ _id: `srv-${++this.seq}`, title: body.title, settings: body.settings });
      return { data: { decks: [...own] } };
    }
    if (at < 0) throw Object.assign(new Error("404"), { response: { status: 404 } });
    if (route === "decks-update")
      own[at] = { _id: body.id, title: body.title, settings: body.settings };
    if (route === "decks-delete") own.splice(at, 1);
    return { data: [...own] };
  };

  sent = (route: string) => this.requests.filter((r) => r.route === route);
}

let server: DecksServer;
let ctx: Ctx;

const localDeck = (key: string, title = key): DeckGrid => ({
  key,
  title,
  icon: "",
  storageType: "local",
  columns: [{ id: `${key}-c1`, key: 1, type: "tr", settings: { updateIntervalMs: 60000 } }]
});
const serverDeck = (id: string, title = id) => ({
  _id: id,
  title: `${title}|`,
  settings: { columns: [{ id: `${id}-c1`, key: 1, type: "to", settings: {} }] }
});
const storedLocal = () =>
  (JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "{}").decks ?? []) as DeckGrid[];
const keys = () => ctx.decks.decks.map((d) => d.key);

const login = (username: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username }, username } as any);

function Probe() {
  ctx = React.useContext(DeckGridContext);
  return null;
}
const tree = (extra?: React.ReactNode) => (
  <DeckManager>
    {() => (
      <>
        <Probe />
        {extra}
      </>
    )}
  </DeckManager>
);
const start = async (username: string, extra?: React.ReactNode) => {
  login(username);
  const view = render(tree(extra));
  await waitFor(() => expect(ctx.isDecksLoading).toBe(false));
  return {
    ...view,
    switchTo: async (next: string) => {
      login(next);
      view.rerender(tree(extra));
      await act(async () => {});
      await waitFor(() => expect(ctx.isDecksLoading).toBe(false));
    }
  };
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(getAccessToken).mockImplementation((username) => `token-of-${username}`);
  vi.mocked(error).mockClear();
  let n = 0;
  vi.mocked(uuid.v4).mockImplementation((() => `uuid-${++n}`) as any);
  server = new DecksServer();
  vi.spyOn(axios, "post").mockImplementation(server.handle as any);
  localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: [localDeck("local-1")] }));
});

describe("DeckManager: decks saved to the account", () => {
  it("gives a new deck the id of the server, so later changes and a deletion reach it", async () => {
    await start("alice");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...localDeck("client-uuid", "News"), storageType: "account" });
    });
    expect(keys()).toEqual(["srv-1", "local-1"]);

    act(() => ctx.setActiveDeck("srv-1"));
    await act(async () => ctx.add({ key: 9, type: "faq", settings: {} }));
    expect(server.sent("decks-update").at(-1)?.body).toMatchObject({ id: "srv-1" });
    expect(server.decks.alice[0].settings.columns).toHaveLength(2);

    await act(async () => {
      await ctx.removeDeck(ctx.decks.decks.find((d) => d.key === "srv-1")!);
    });
    expect(server.decks.alice).toEqual([]);
    expect(keys()).toEqual(["local-1"]);
  });

  it("adds nothing when the server refused the new deck", async () => {
    await start("alice");
    server.failing.add("decks-add");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...localDeck("client-uuid"), storageType: "account" });
    });

    expect(error).toHaveBeenCalled();
    expect(keys()).toEqual(["local-1"]);
  });

  it("moves a local deck to the account: server id, still open, local copy gone", async () => {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ decks: [localDeck("local-1"), localDeck("local-2")] })
    );
    await start("alice");
    act(() => ctx.setActiveDeck("local-2"));

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...localDeck("local-2"), storageType: "account" });
    });

    expect(keys()).toEqual(["srv-1", "local-1"]);
    expect(ctx.activeDeck).toBe("srv-1");
    expect(ctx.layout.key).toBe("srv-1");
    expect(storedLocal().map((d) => d.key)).toEqual(["local-1"]);
  });

  const column = (id: string, key: number) => ({ id, key, type: "faq", settings: {} }) as any;
  /** Another tab adds a column to a deck that is stored here. */
  const addInOtherTab = (key: string) =>
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({
        decks: storedLocal().map((d) =>
          d.key === key ? { ...d, columns: [...d.columns, column("x", 2)] } : d
        )
      })
    );

  it.each<[string, string, DeckGrid["storageType"]]>([
    ["is on its way to the account", "local-1", "account"],
    ["comes back from there, as the server did not let it go", "srv-a", "local"]
  ])("keeps what another tab adds to a deck while it %s", async (_case, key, storageType) => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    server.failing.add("decks-delete");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));

    let saving: Promise<unknown> | undefined;
    act(() => {
      const deck = ctx.decks.decks.find((d) => d.key === key)!;
      saving = ctx.pushOrUpdateDeck({ ...deck, storageType });
    });
    addInOtherTab(key);
    await act(async () => {
      answer();
      await saving;
    });
    expect(
      storedLocal()
        .find((d) => d.key === key)
        ?.columns.at(-1)?.id
    ).toBe("x");
  });

  it("keeps a deck that gets another title in another tab while it is on its way to the account", async () => {
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));

    let saving: Promise<unknown> | undefined;
    act(() => {
      const deck = ctx.decks.decks.find((d) => d.key === "local-1")!;
      saving = ctx.pushOrUpdateDeck({ ...deck, title: "Mine", storageType: "account" });
    });
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ decks: storedLocal().map((d) => ({ ...d, title: "Theirs" })) })
    );
    await act(async () => {
      answer();
      await saving;
    });
    expect(server.decks.alice.at(-1)!.title).toMatch(/^Mine/);
    expect(storedLocal().map(({ title }) => title)).toEqual(["Theirs"]);
  });

  it("sends changes one after the other, so the server ends with the last one", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    expect(server.sent("decks-update")).toHaveLength(1);

    // They have signed out by then.
    vi.mocked(getAccessToken).mockReturnValue(undefined);
    await act(async () => answer());
    expect(server.decks.alice[0].settings.columns.map(({ type }) => type)).toEqual([
      "to",
      "faq",
      "wn"
    ]);
  });

  it("sends the changes that wait as one, so nobody waits for each of them", async () => {
    server.decks.alice = [serverDeck("srv-a"), serverDeck("srv-b")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 7, type: "tr", settings: {} }));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    act(() => ctx.setActiveDeck("srv-b"));
    await act(async () => ctx.add({ key: 7, type: "no", settings: {} }));
    act(() => ctx.setActiveDeck("srv-a"));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    const saved = ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" });
    await act(async () => {
      answer();
      expect(await saved).toBe(true);
    });

    expect(server.sent("decks-update").map(({ body }) => body.id)).toEqual([
      "srv-a",
      "srv-a",
      "srv-b"
    ]);
    const types = ({ settings }: { settings: { columns: any[] } }) =>
      settings.columns.map((c) => c.type);
    expect(server.decks.alice.map(types)).toEqual([
      ["to", "tr", "faq", "wn"],
      ["to", "no"]
    ]);
    expect(server.decks.alice[0].title).toBe("New name|");

    await act(async () => ctx.add({ key: 10, type: "u", settings: {} }));
    expect(types(server.decks.alice[0])).toEqual(["to", "tr", "faq", "wn", "u"]);
  });

  it("sends a change that comes after a deletion after it", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 7, type: "tr", settings: {} }));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    const moved = ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" });
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    await act(async () => {
      answer();
      await moved;
    });

    expect(server.requests.map(({ route }) => route)).toEqual([
      "decks",
      "decks-update",
      "decks-update",
      "decks-delete",
      "decks-update"
    ]);
    // Too late for the deck on the server, and they are told.
    expect(vi.mocked(error).mock.calls).toEqual([["decks.columns.failed-update"]]);
  });

  it("tells everyone whose change was sent as one when it was refused", async () => {
    server.decks.alice = [serverDeck("srv-a", "Old name")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 7, type: "tr", settings: {} }));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    const saved = ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" });
    server.failing.add("decks-update");
    await act(async () => {
      answer();
      expect(await saved).toBe(false);
    });
    expect(server.sent("decks-update")).toHaveLength(2);
    expect(ctx.layout.title).toBe("Old name");
    expect(vi.mocked(error).mock.calls.flat().sort()).toEqual([
      "decks.columns.failed-update",
      "decks.columns.failed-update",
      "decks.deck-save-error"
    ]);
  });

  it("reads the decks after the changes on their way when the page is opened again", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    const page = await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    page.unmount();
    render(tree());
    await act(async () => answer());
    await waitFor(() => expect(ctx.isDecksLoading).toBe(false));

    await act(async () => ctx.add({ key: 10, type: "tr", settings: {} }));
    expect(server.decks.alice[0].settings.columns.map(({ type }) => type)).toEqual([
      "to",
      "faq",
      "wn",
      "tr"
    ]);
  });

  it("reads the decks of another account while a change has no answer yet", async () => {
    server.decks.alice = [serverDeck("alice-1")];
    server.decks.bob = [serverDeck("bob-1")];
    const view = await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    server.gate = null;

    await view.switchTo("bob").finally(() => answer());
    expect(keys()).toEqual(["bob-1", "local-1"]);
  });

  it("sends a change that had to wait with the token of then", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));

    vi.mocked(getAccessToken).mockReturnValue("new-token-of-alice");
    await act(async () => answer());
    expect(server.sent("decks-update").map(({ body }) => body.code)).toEqual([
      "token-of-alice",
      "new-token-of-alice"
    ]);
    expect(server.decks.alice[0].settings.columns).toHaveLength(3);
  });

  it("neither waits for a read of a page that was left nor shows an error for it", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    let answer = () => {};
    onTestFinished(() => answer());
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    login("alice");
    const page = render(tree());
    await act(async () => {});
    page.unmount();
    server.gate = null;

    await start("alice");
    expect(keys()).toEqual(["srv-a", "local-1"]);
    expect(error).not.toHaveBeenCalled();
  });

  it("lists a deck once that has reached the account after the page was left", async () => {
    const page = await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => {
      void ctx.pushOrUpdateDeck({ ...localDeck("local-1"), storageType: "account" });
    });
    page.unmount();
    render(tree());
    await act(async () => answer());
    await waitFor(() => expect(ctx.isDecksLoading).toBe(false));
    expect(keys()).toEqual(["srv-1"]);
  });

  it("does not read the decks of an account that has signed out before its turn came", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    const page = await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    page.unmount();

    const { rerender } = render(tree());
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: null, username: undefined } as any);
    rerender(tree());
    await act(async () => answer());
    expect(server.sent("decks-update")).toHaveLength(1);
    expect(server.sent("decks")).toHaveLength(1);
  });

  it("keeps a deck that is made while the decks are being read", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    let answer = () => {};
    vi.mocked(axios.post).mockImplementationOnce(async () => {
      const read = { data: [...server.decks.alice] };
      await new Promise<void>((resolve) => (answer = resolve));
      return read;
    });
    login("alice");
    render(tree());
    let saving: unknown;
    await act(async () => {
      saving = ctx.pushOrUpdateDeck({ ...localDeck("client-uuid"), storageType: "account" });
    });
    await act(async () => {
      answer();
      await saving;
    });
    await waitFor(() => expect(ctx.isDecksLoading).toBe(false));

    expect(keys()).toEqual(["srv-a", "srv-1", "local-1"]);
  });

  it("sends a change after one that failed", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    server.failing.add("decks-update");
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    server.failing.clear();
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    expect(server.decks.alice[0].settings.columns).toHaveLength(3);
  });

  it("moves an account deck to this browser: deleted there, stored here", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], storageType: "local" });
    });

    expect(server.decks.alice).toEqual([]);
    expect(
      storedLocal()
        .map((d) => d.key)
        .sort()
    ).toEqual(["local-1", "srv-a"]);
  });

  it("keeps a deck on its way to this browser when the page is left meanwhile", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    const { unmount } = await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));

    let saving: Promise<unknown> | undefined;
    act(() => {
      saving = ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], storageType: "local" });
    });
    expect(keys()).toEqual(["srv-a", "local-1"]);
    expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "srv-a"]);

    unmount();
    answer();
    await saving;
    expect(server.decks.alice).toEqual([]);
    expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "srv-a"]);
  });

  it("leaves no copy here of a deck the server did not let go", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    server.failing.add("decks-delete");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], storageType: "local" });
    });

    expect(error).toHaveBeenCalled();
    expect(keys()).toEqual(["srv-a", "local-1"]);
    expect(storedLocal().map((d) => d.key)).toEqual(["local-1"]);
  });

  it.each([500, 504])(
    "keeps the copy here when the answer is %i: the deck may still be deleted",
    async (status) => {
      server.decks.alice = [serverDeck("srv-a")];
      await start("alice");
      vi.mocked(axios.post).mockRejectedValueOnce(
        Object.assign(new Error("server error"), { response: { status } })
      );
      await act(
        async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" }))
      );
      expect(error).toHaveBeenCalledWith("decks.deck-save-error");
      expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "srv-a"]);
    }
  );

  it.each<[string, () => Promise<unknown>, string[]]>([
    [
      "moves",
      () => ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" }),
      ["local-1", "srv-a"]
    ],
    ["deletes", () => ctx.removeDeck(ctx.layout), ["local-1"]]
  ])("%s a deck that is gone from the server already", async (_, change, left) => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    server.decks.alice = [];
    await act(async () => void (await change()));
    expect(error).not.toHaveBeenCalled();
    expect(keys()).toEqual(left);
    expect(storedLocal().map((d) => d.key)).toEqual(left);
  });

  it.each<[string, string, string[]]>([
    ["is only here by now, such as moved in another tab", "keeps", ["local-1", "srv-a"]],
    ["is in the account and here, as a move had no answer", "deletes", ["local-1"]]
  ])("a deck that %s: the deletion %s the copy here", async (where, _, left) => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    if (where.startsWith("is only here")) server.decks.alice = [];
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ decks: [localDeck("local-1"), localDeck("srv-a")] })
    );

    await act(async () => void (await ctx.removeDeck(ctx.layout)));

    expect(server.decks.alice).toEqual([]);
    expect(storedLocal().map((d) => d.key)).toEqual(left);
    expect(ctx.decks.decks.map((d) => [d.key, d.storageType])).toEqual(
      left.map((key) => [key, "local"])
    );
  });

  it("keeps a copy that another tab stores while the deck is being deleted", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));

    let deletion: Promise<unknown> | undefined;
    act(() => void (deletion = ctx.removeDeck(ctx.layout)));
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: [localDeck("srv-a")] }));
    await act(async () => {
      answer();
      await deletion;
    });

    expect(server.decks.alice).toEqual([]);
    expect(storedLocal().map((d) => d.key)).toEqual(["srv-a"]);
  });

  it("leaves the local decks of another tab alone", async () => {
    server.decks.alice = [serverDeck("srv-a"), serverDeck("srv-b")];
    await start("alice");
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ decks: [localDeck("local-1"), localDeck("other-tab")] })
    );

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], title: "New name" });
    });
    await act(async () => {
      await ctx.removeDeck(ctx.decks.decks[1]);
    });

    expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "other-tab"]);
  });

  it.each(["not found", "refused"])(
    "keeps the only copy when the move is tried again after the answer was lost: %s",
    async (secondAnswer) => {
      server.decks.alice = [serverDeck("srv-a")];
      await start("alice");
      const move = () =>
        act(
          async () =>
            void (await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], storageType: "local" }))
        );

      vi.mocked(axios.post).mockImplementationOnce((async (url: string, body: any) => {
        await server.handle(url, body);
        throw new Error("Network Error");
      }) as any);
      await move();
      expect(server.decks.alice).toEqual([]);
      if (secondAnswer === "refused") server.failing.add("decks-delete");
      await move();

      expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "srv-a"]);
    }
  );

  it.each(["account", "local"] as const)(
    "saves the columns of the account, not those of a copy an earlier move has left here: %s",
    async (storageType) => {
      server.decks.alice = [serverDeck("srv-a")];
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: [localDeck("srv-a")] }));
      await start("alice");
      await act(
        async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New", storageType }))
      );
      expect(ctx.layout).toMatchObject({ title: "New", storageType, columns: [{ type: "to" }] });
    }
  );

  describe("with the same local deck open in another tab", () => {
    /** The other tab has added a column after the last change here. */
    const start2 = async () => {
      localStorage.setItem(
        LOCAL_KEY,
        JSON.stringify({
          decks: [{ ...localDeck("local-1"), columns: [column("a", 1), column("b", 2)] }]
        })
      );
      await start("alice");
      await act(async () => ctx.updateColumnIntervalMs("a", 5));
      localStorage.setItem(
        LOCAL_KEY,
        JSON.stringify({
          decks: [
            { ...localDeck("local-1"), columns: [column("x", 3), column("a", 1), column("b", 2)] }
          ]
        })
      );
    };
    const stored = () => storedLocal()[0].columns.map(({ id }) => id);

    it.each<[string, () => unknown, string[]]>([
      [
        "a new column",
        () => ctx.add({ key: 3, type: "wn", settings: {} } as any),
        ["x", "a", "b", "uuid-3"]
      ],
      ["a removed one", () => ctx.deleteColumn("a"), ["x", "b"]],
      ["a moved one", () => ctx.reOrder(1, 0), ["b", "x", "a"]],
      ["a changed one", () => ctx.updateColumnIntervalMs("b", 5), ["x", "a", "b"]],
      ["a new name", () => ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New" }), ["x", "a", "b"]]
    ])("%s leaves the change of that tab alone", async (_name, change, expected) => {
      await start2();
      await act(async () => void (await change()));
      expect(stored()).toEqual(expected);
      expect(ctx.layout.columns.map(({ id }) => id)).toEqual(expected);
      expect(new Set(storedLocal()[0].columns.map(({ key }) => key)).size).toBe(expected.length);
    });

    it("takes the change of that tab along to the account", async () => {
      await start2();
      await act(
        async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "account" }))
      );
      expect(server.decks.alice[0].settings.columns.map(({ id }) => id)).toEqual(["x", "a", "b"]);
    });
  });

  const fillStorage = () =>
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

  it("keeps every change on screen when the browser has no room to store it", async () => {
    await start("alice");
    const setItem = fillStorage();
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    await act(async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" })));
    setItem.mockRestore();
    expect(ctx.layout.title).toBe("New name");
    expect(ctx.layout.columns.map(({ type }) => type)).toEqual(["tr", "faq", "wn"]);
  });

  it("stores such changes with the next one, on top of what another tab has stored since", async () => {
    await start("alice");
    const setItem = fillStorage();
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" })));
    const [, faq] = ctx.layout.columns;
    setItem.mockRestore();
    const [deck] = storedLocal();
    const otherTabs = { id: "x", key: 2, type: "wn", settings: {} };
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ decks: [{ ...deck, columns: [...deck.columns, otherTabs] }] })
    );

    for (const updateIntervalMs of [5, 6]) {
      await act(async () => ctx.updateColumnIntervalMs(faq.id, updateIntervalMs));
      expect(storedLocal()[0].columns.map(({ id }) => id)).toEqual([
        deck.columns[0].id,
        "x",
        faq.id
      ]);
      expect(storedLocal()[0].title).toBe("New name");
      expect(ctx.layout.columns.at(-1)?.settings).toEqual({ updateIntervalMs });
    }
  });

  it("leaves a deck on the server when the browser has no room for it", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    const { switchTo } = await start("alice");
    const setItem = fillStorage();
    let saved: unknown;
    await act(
      async () => void (saved = await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" }))
    );
    setItem.mockRestore();
    expect(saved).toBe(false);
    expect(error).toHaveBeenCalled();
    expect(server.sent("decks-delete")).toEqual([]);
    expect(ctx.layout).toMatchObject({ key: "srv-a", storageType: "account" });

    // It is not here either: not for another account, nor with a later change.
    await switchTo("bob");
    expect(keys()).toEqual(["local-1"]);
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    expect(storedLocal().map(({ key }) => key)).toEqual(["local-1"]);
  });

  it("keeps such changes when a deck cannot be moved here either", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    act(() => ctx.setActiveDeck("local-1"));
    const setItem = fillStorage();
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(async () => ctx.add({ key: 9, type: "wn", settings: {} }));
    const types = () => ctx.layout.columns.map(({ type }) => type);
    await act(
      async () => void (await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], storageType: "local" }))
    );
    expect(types()).toEqual(["tr", "faq", "wn"]);
    setItem.mockRestore();

    await act(async () => ctx.add({ key: 10, type: "to", settings: {} }));
    expect(types()).toEqual(["tr", "faq", "wn", "to"]);
    expect(storedLocal()).toEqual([ctx.layout]);
  });

  it("takes along to the account what the browser had no room for", async () => {
    await start("alice");
    const setItem = fillStorage();
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    await act(
      async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "account" }))
    );
    setItem.mockRestore();
    expect(server.decks.alice[0].settings.columns.map(({ type }) => type)).toEqual(["tr", "faq"]);
  });

  it("saves the columns of the account deck after a move here that had no answer", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    vi.mocked(axios.post).mockRejectedValueOnce(new Error("timeout"));
    await act(
      async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" }))
    );
    await act(async () => ctx.add({ key: 8, type: "faq", settings: {} }));
    expect(storedLocal().map((d) => d.key)).toEqual(["local-1", "srv-a"]);
    await act(async () => void (await ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" })));
    expect(server.decks.alice[0].settings.columns.map(({ type }) => type)).toEqual(["to", "faq"]);
  });

  it.each(["before", "while"])(
    "leaves the copy alone that another tab stores %s the deck is saved here",
    async (when) => {
      server.decks.alice = [serverDeck("srv-a")];
      await start("alice");
      let answer = () => {};
      server.gate = new Promise<void>((resolve) => (answer = resolve));
      // That tab moves the deck to the browser: stored first, then deleted on the server.
      const moved = [localDeck("local-1"), localDeck("srv-a")];
      const store = () => localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: moved }));
      if (when === "before") store();
      const saved = ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" });
      if (when === "while") store();
      await act(async () => {
        answer();
        expect(await saved).toBe(true);
      });
      expect(storedLocal()).toEqual(moved);
    }
  );

  it("keeps what another tab adds after a move here that had no answer", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    const move = (title: string) =>
      ctx.pushOrUpdateDeck({ ...ctx.layout, title, storageType: "local" });
    vi.mocked(axios.post).mockImplementationOnce((async (url: string, body: any) => {
      await server.handle(url, body);
      throw new Error("timeout");
    }) as any);
    await act(async () => void (await move("First")));
    expect(server.decks.alice).toEqual([]);
    const addThere = (id: string, key: number) => {
      const decks = storedLocal();
      decks.find((d) => d.key === "srv-a")!.columns.push({ id, key, type: "faq", settings: {} });
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks }));
    };
    addThere("before", 2);

    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    const moved = move("Second");
    addThere("while", 3);
    await act(async () => {
      answer();
      expect(await moved).toBe(true);
    });

    const [deck] = storedLocal().filter((d) => d.key === "srv-a");
    expect(deck).toMatchObject({ title: "Second", storageType: "local" });
    expect(deck.columns.map(({ id, key }) => [id, key])).toEqual([
      ["srv-a-c1", 1],
      ["before", 2],
      ["while", 3]
    ]);
    expect(ctx.layout.columns).toEqual(deck.columns);
  });

  it("keeps the settings another tab gives a column after a move here that had no answer", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    await start("alice");
    const move = () => ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" });
    const lost = (async (url: string, body: any) => {
      await server.handle(url, body).catch(() => {});
      throw new Error("timeout");
    }) as any;
    vi.mocked(axios.post).mockImplementationOnce(lost);
    await act(async () => void (await move()));
    const decks = storedLocal();
    decks.find((d) => d.key === "srv-a")!.columns[0].settings = { updateIntervalMs: 5 } as any;
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks }));

    // Also when the next answer is lost as well.
    vi.mocked(axios.post).mockImplementationOnce(lost);
    await act(async () => void (await move()));
    await act(async () => expect(await move()).toBe(true));

    expect(storedLocal().find((d) => d.key === "srv-a")!.columns[0].settings).toEqual({
      updateIntervalMs: 5
    });
  });

  it("does not bring back a column deleted after a move here that failed", async () => {
    const deck = serverDeck("srv-a");
    deck.settings.columns.push({ id: "gone", key: 2, type: "faq", settings: {} });
    server.decks.alice = [deck];
    await start("alice");
    const move = () => ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" });
    vi.mocked(axios.post).mockRejectedValueOnce(
      Object.assign(new Error("500"), { response: { status: 500 } })
    );
    await act(async () => void (await move()));
    await act(async () => ctx.deleteColumn("gone"));
    await waitFor(() => expect(server.decks.alice[0].settings.columns).toHaveLength(1));

    await act(async () => expect(await move()).toBe(true));

    expect(
      storedLocal()
        .find((d) => d.key === "srv-a")!
        .columns.map(({ id }) => id)
    ).toEqual(["srv-a-c1"]);
  });

  it("takes the changes of both sides along after a move here that failed", async () => {
    const column = (id: string, key: number) => ({ id, key, type: "faq", settings: {} });
    const deck = serverDeck("srv-a");
    deck.settings.columns[0].settings = { updateIntervalMs: 1 };
    deck.settings.columns.push(column("gone-here", 2), column("gone-there", 3));
    server.decks.alice = [deck];
    await start("alice");
    const move = () => ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" });
    vi.mocked(axios.post).mockRejectedValueOnce(
      Object.assign(new Error("500"), { response: { status: 500 } })
    );
    await act(async () => void (await move()));
    const decks = storedLocal();
    const copy = decks.find((d) => d.key === "srv-a")!;
    copy.columns = [...copy.columns.slice(0, 2), column("new-there", 4)] as any;
    copy.columns[0].settings = { updateIntervalMs: 1, query: "there" } as any;
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks }));
    await act(async () => ctx.deleteColumn("gone-here"));
    await act(async () => ctx.updateColumnIntervalMs("srv-a-c1", 7));
    await act(async () => ctx.add({ key: 4, type: "faq", settings: {} }));
    const added = ctx.layout.columns.at(-1)!.id;

    await act(async () => expect(await move()).toBe(true));

    const { columns } = storedLocal().find((d) => d.key === "srv-a")!;
    expect(columns.map(({ id }) => id)).toEqual(["srv-a-c1", added, "new-there"]);
    expect(columns[0].settings).toEqual({ query: "there", updateIntervalMs: 7 });
    expect(new Set(columns.map(({ key }) => key)).size).toBe(3);
  });

  it("does not wait for an answer for ever", async () => {
    await start("alice");
    expect(vi.mocked(axios.post).mock.calls[0][2]).toMatchObject({ timeout: 30_000 });
  });

  it("keeps everything as it was when an update of the settings failed", async () => {
    server.decks.alice = [serverDeck("srv-a", "Old name")];
    await start("alice");
    server.failing.add("decks-update");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.decks.decks[0], title: "New name" });
    });

    expect(error).toHaveBeenCalled();
    expect(ctx.decks.decks[0].title).toBe("Old name");
  });
});

describe("DeckManager: settings of the open deck", () => {
  it("keeps a new name and storage through the next column change", async () => {
    server.decks.alice = [serverDeck("srv-a", "Old name")];
    await start("alice");
    act(() => ctx.setActiveDeck("srv-a"));

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.layout, title: "New name" });
    });
    expect(ctx.layout.title).toBe("New name");

    await act(async () => ctx.add({ key: 9, type: "faq", settings: {} }));
    expect(ctx.decks.decks[0].title).toBe("New name");
    expect(server.decks.alice[0].title).toBe("New name|");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...ctx.layout, storageType: "local" });
    });
    const updates = server.sent("decks-update").length;
    await act(async () => ctx.add({ key: 10, type: "wn", settings: {} }));
    expect(server.sent("decks-update")).toHaveLength(updates);
    expect(storedLocal().find((d) => d.key === "srv-a")?.columns).toHaveLength(3);
  });

  it("does not save a deck that was only opened", async () => {
    server.decks.alice = [serverDeck("srv-a"), serverDeck("srv-b")];
    await start("alice");

    await act(async () => ctx.setActiveDeck("srv-b"));
    expect(ctx.layout.key).toBe("srv-b");
    expect(server.sent("decks-update")).toHaveLength(0);
  });
});

describe("DeckManager: account changes", () => {
  it("asks for the decks once and opens the deck that was open last", async () => {
    server.decks.alice = [serverDeck("srv-a"), serverDeck("srv-b")];
    localStorage.setItem("ecency_d_ad", JSON.stringify("srv-b"));
    await start("alice");

    expect(server.sent("decks")).toHaveLength(1);
    expect(ctx.activeDeck).toBe("srv-b");
  });

  it("opens the first account deck in a browser that has not opened one yet", async () => {
    server.decks.alice = [serverDeck("srv-a")];
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: [] }));
    await start("alice");

    expect(keys()).toEqual(["srv-a"]);
    expect(ctx.activeDeck).toBe("srv-a");
  });

  it("keeps the open deck when another one is made or moved", async () => {
    await start("alice");
    expect(ctx.activeDeck).toBe("local-1");

    await act(async () => {
      await ctx.pushOrUpdateDeck({ ...localDeck("client-uuid"), storageType: "account" });
    });
    expect(ctx.activeDeck).toBe("local-1");
  });

  it("drops the decks of the previous account", async () => {
    server.decks.alice = [serverDeck("alice-1")];
    server.decks.bob = [serverDeck("bob-1")];
    const view = await start("alice");
    expect(keys()).toEqual(["alice-1", "local-1"]);

    await view.switchTo("bob");
    expect(keys()).toEqual(["bob-1", "local-1"]);
    expect(ctx.activeDeck).toBe("bob-1");
    expect(ctx.layout.key).toBe("bob-1");

    await view.switchTo("alice");
    expect(keys()).toEqual(["alice-1", "local-1"]);
  });

  it("ignores decks of an account that answer after the switch", async () => {
    server.decks.alice = [serverDeck("alice-1")];
    server.decks.bob = [serverDeck("bob-1")];
    let open = () => {};
    server.gate = new Promise((r) => (open = r));
    login("alice");
    const view = render(tree());
    await act(async () => {});
    login("bob");
    view.rerender(tree());
    await act(async () => {});
    expect(ctx.isDecksLoading).toBe(true);
    await act(async () => open());
    await waitFor(() => expect(ctx.isDecksLoading).toBe(false));

    expect(keys()).toEqual(["bob-1", "local-1"]);
  });

  it("does not add a deck to the next account when its save answers after the switch", async () => {
    const view = await start("alice");
    let open = () => {};
    server.gate = new Promise((r) => (open = r));
    let saving: unknown;
    await act(async () => {
      saving = ctx.pushOrUpdateDeck({ ...localDeck("client-uuid"), storageType: "account" });
    });
    server.gate = null;
    await view.switchTo("bob");
    await act(async () => {
      open();
      await saving;
    });

    expect(server.decks.alice).toHaveLength(1);
    expect(keys()).toEqual(["local-1"]);
  });

  it("shows a default deck when nothing is stored, and stores it with its first change", async () => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ decks: [] }));
    await start("alice");
    expect(ctx.layout.title).toBe("Default");

    await act(async () => ctx.add({ key: 9, type: "faq", settings: {} }));
    expect(ctx.layout.columns).toHaveLength(2);
    expect(storedLocal()).toHaveLength(1);
  });
});

describe("Deck settings dialog", () => {
  const open = () => {
    server.decks.alice = [serverDeck("srv-a", "Alpha")];
    return start("alice", <DeckToolbarManager isExpanded={true} />);
  };
  const nameInput = () =>
    screen.getByPlaceholderText("decks.deck-name-placeholder") as HTMLInputElement;
  const localBox = () => screen.getByRole("checkbox", { name: "decks.save-locally" });

  it("lets a deck be renamed and keeps the storage choice while typing", async () => {
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "decks.edit-deck" })[0]);
    expect(nameInput().value).toBe("Alpha");

    fireEvent.click(localBox());
    fireEvent.change(nameInput(), { target: { value: "Beta" } });
    expect(nameInput().value).toBe("Beta");
    expect(localBox()).toHaveAttribute("aria-checked", "true");
  });

  it("opens an empty form with + after another deck was edited", async () => {
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "decks.edit-deck" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "g.cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "decks.add-deck" }));

    expect(nameInput().value).toBe("");
    fireEvent.change(nameInput(), { target: { value: "Second" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "decks.create" }));
    });
    expect(server.decks.alice.map((d) => d.title)).toEqual(["Alpha|", "Second|"]);
  });

  it("saves the current columns, not those from when the dialog was opened before", async () => {
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "decks.edit-deck" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "g.cancel" }));
    await act(async () => ctx.add({ key: 9, type: "faq", settings: {} }));

    fireEvent.click(screen.getAllByRole("button", { name: "decks.edit-deck" })[0]);
    fireEvent.change(nameInput(), { target: { value: "Beta" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "g.save" }));
    });
    expect(server.decks.alice[0].title).toBe("Beta|");
    expect(server.decks.alice[0].settings.columns).toHaveLength(2);
    expect(ctx.layout.columns).toHaveLength(2);
  });

  it("stays open until the deck is saved, with what was typed when that fails", async () => {
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "decks.edit-deck" })[0]);
    fireEvent.change(nameInput(), { target: { value: "Beta" } });
    const save = () =>
      act(async () => void fireEvent.click(screen.getByRole("button", { name: "g.save" })));

    let answer = () => {};
    server.gate = new Promise<void>((resolve) => (answer = resolve));
    server.failing.add("decks-update");
    await save();
    expect(screen.getByRole("button", { name: "g.cancel" })).toBeDisabled();
    const closeButtons = screen
      .getAllByRole("button")
      .filter((button) => /close/i.test(button.getAttribute("aria-label") ?? ""));
    expect(closeButtons.length).toBeGreaterThan(0);
    closeButtons.forEach((button) => fireEvent.click(button));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyUp(document, { key: "Escape" });
    // Longer than a dialog takes to fade out.
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 400))));
    expect(nameInput().value).toBe("Beta");

    await act(async () => answer());
    expect(nameInput().value).toBe("Beta");

    server.failing.clear();
    await save();
    await waitFor(() =>
      expect(screen.queryByPlaceholderText("decks.deck-name-placeholder")).toBeNull()
    );
    expect(server.decks.alice[0].title).toBe("Beta|");
  });

  it("gives every new deck its own column id", async () => {
    await open();
    for (const title of ["One", "Two"]) {
      fireEvent.click(screen.getByRole("button", { name: "decks.add-deck" }));
      fireEvent.change(nameInput(), { target: { value: title } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "decks.create" }));
      });
    }
    const ids = ctx.decks.decks
      .filter((d) => ["One", "Two"].includes(d.title))
      .map((d) => d.columns[0].id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});
