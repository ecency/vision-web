import {
  AUTOSAVE_COOLDOWN_MS,
  AUTOSAVE_DEBOUNCE_MS,
  AUTOSAVE_FAIL_THRESHOLD,
  AUTOSAVE_MAX_TRIES,
  AUTOSAVE_MIN_INTERVAL_MS
} from "@/app/publish/_hooks/autosave-policy";
import { act, renderHook } from "@testing-library/react";
import { useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saveToDraft = vi.hoisted(() => vi.fn());
const isActiveTab = vi.hoisted(() => ({ current: true }));

vi.mock("@/app/publish/_api", () => ({
  useSaveDraftApi: () => ({ mutateAsync: saveToDraft })
}));

vi.mock("@/app/publish/_hooks/use-draft-tab-coordinator", () => ({
  useDraftTabCoordinator: () => ({
    isActiveTab: isActiveTab.current,
    isBehind: () => false,
    recordSave: vi.fn(),
    recordAnswer: vi.fn(),
    recordLoad: vi.fn()
  })
}));

const activeUsername = vi.hoisted(() => ({ current: "alice" as string | undefined }));
vi.mock("@/core/hooks/use-active-username", () => ({
  useActiveUsername: () => activeUsername.current
}));

const { useDraftAutosave } = await import("@/app/publish/_hooks/use-draft-autosave");

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

const SNAPSHOT = { title: "a title", content: "a body" };

function renderAutosave(initial: Record<string, unknown>) {
  return renderHook(
    ({ snapshot }: { snapshot: Record<string, unknown> }) =>
      useDraftAutosave({ enabled: true, snapshot }),
    { initialProps: { snapshot: initial } }
  );
}

describe("useDraftAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveToDraft.mockReset();
    saveToDraft.mockResolvedValue(undefined);
    isActiveTab.current = true;
    activeUsername.current = "alice";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits while an image is still uploading, and saves once it is in the body", async () => {
    const { rerender } = renderHook(
      ({ snapshot, paused }: { snapshot: Record<string, unknown>; paused: boolean }) =>
        useDraftAutosave({ enabled: true, snapshot, paused }),
      { initialProps: { snapshot: { content: "![](blob:x)" }, paused: true } }
    );
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).not.toHaveBeenCalled();

    rerender({ snapshot: { content: "![](https://image)" }, paused: false });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  // Nobody types after the last edit, so nothing else would ever try again.
  it("tries a save that failed again, and slows down when the server keeps refusing", async () => {
    saveToDraft.mockRejectedValue(new Error("network"));
    renderAutosave({ title: "a title", content: "the end of a post" });

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);
    for (let tries = 2; tries <= AUTOSAVE_FAIL_THRESHOLD; tries++) {
      await advance(AUTOSAVE_MIN_INTERVAL_MS);
      expect(saveToDraft).toHaveBeenCalledTimes(tries);
    }
    await advance(AUTOSAVE_COOLDOWN_MS - 1000);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD);

    saveToDraft.mockResolvedValue(undefined);
    await advance(1000);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD + 1);
    await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD + 1);
  });

  it("does not save what the page fills into an opened draft, but what its author changes", async () => {
    const draft = { title: "a title", content: "a body", metaDescription: "", links: [] };
    const { rerender } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ draftId: "d1", enabled: true, snapshot }),
      { initialProps: { snapshot: draft as Record<string, unknown> } }
    );
    rerender({ snapshot: { ...draft, metaDescription: "a body" } });
    await advance(3000);
    rerender({ snapshot: { ...draft, metaDescription: "a body", links: ["a post"] } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).not.toHaveBeenCalled();

  });

  // A screen reader presses a button with a click alone, a dictated text has no key.
  it.each(["pointerdown", "click", "keydown", "beforeinput", "drop"])(
    "saves what changes after a %s, not after one before the draft was there",
    async (event) => {
      const touch = () => document.body.dispatchEvent(new Event(event, { bubbles: true }));
      const { rerender } = renderHook(
        ({ isLoaded, about }: { isLoaded: boolean; about: string }) => {
          const snapshot = useMemo(() => ({ ...SNAPSHOT, about }), [about]);
          return useDraftAutosave({ draftId: "d1", enabled: true, isLoaded, snapshot });
        },
        { initialProps: { isLoaded: false, about: "" } }
      );
      touch();
      rerender({ isLoaded: true, about: "" });
      rerender({ isLoaded: true, about: "filled in" });
      await advance(AUTOSAVE_DEBOUNCE_MS);
      expect(saveToDraft).not.toHaveBeenCalled();

      touch();
      rerender({ isLoaded: true, about: "my own" });
      await advance(AUTOSAVE_DEBOUNCE_MS);
      expect(saveToDraft).toHaveBeenCalledTimes(1);
    }
  );

  it("saves a text that changed without a touch of the page", async () => {
    const { rerender } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ draftId: "d1", enabled: true, snapshot }),
      { initialProps: { snapshot: SNAPSHOT as Record<string, unknown> } }
    );
    rerender({ snapshot: { ...SNAPSHOT, content: "dictated" } });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  it("shows a failure once, and gives up on a page nobody writes in", async () => {
    saveToDraft.mockRejectedValue(new Error("network"));
    renderAutosave(SNAPSHOT);
    await advance(AUTOSAVE_DEBOUNCE_MS);
    for (let i = 0; i < 40; i++) await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_MAX_TRIES);
    expect(saveToDraft.mock.calls.map(([options]) => options.isRetry)).toEqual(
      Array.from({ length: AUTOSAVE_MAX_TRIES }, (_, i) => i > 0)
    );
  });

  it("tries as often again for an edit that comes after it gave up", async () => {
    saveToDraft.mockRejectedValue(new Error("network"));
    const { rerender } = renderAutosave(SNAPSHOT);
    await advance(AUTOSAVE_DEBOUNCE_MS);
    for (let i = 0; i < 20; i++) await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_MAX_TRIES);

    rerender({ snapshot: { ...SNAPSHOT, content: "a longer body" } });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_MAX_TRIES + 2);
    for (let i = 0; i < 20; i++) await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(2 * AUTOSAVE_MAX_TRIES);
  });

  it("does not save from a page that was left while its save was failing", async () => {
    let refuse: (e: Error) => void = () => undefined;
    saveToDraft.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    const { unmount } = renderAutosave(SNAPSHOT);
    await advance(AUTOSAVE_DEBOUNCE_MS);
    unmount();
    await act(async () => refuse(new Error("network")));
    await advance(AUTOSAVE_COOLDOWN_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  describe("leaving the page of a draft", () => {
    const openDraft = (props: object = {}) =>
      renderHook(
        ({ snapshot }: { snapshot: Record<string, unknown> }) =>
          useDraftAutosave({ draftId: "d1", enabled: true, snapshot, ...props }),
        { initialProps: { snapshot: SNAPSHOT } }
      );
    const edited = { snapshot: { ...SNAPSHOT, content: "a longer body" } };

    it("saves what was typed since the last save", async () => {
      const { rerender, unmount } = openDraft();
      await advance(1000);
      rerender(edited);
      await advance(1000);
      expect(saveToDraft).not.toHaveBeenCalled();
      unmount();
      await advance(0);
      expect(saveToDraft).toHaveBeenCalledTimes(1);
      expect(saveToDraft.mock.calls[0][0]).toMatchObject({ draftId: "d1", redirect: false });
      await advance(AUTOSAVE_COOLDOWN_MS);
      expect(saveToDraft).toHaveBeenCalledTimes(1);
    });

    it("saves nothing when nothing was typed", async () => {
      const { unmount } = openDraft();
      await advance(AUTOSAVE_COOLDOWN_MS);
      unmount();
      await advance(AUTOSAVE_COOLDOWN_MS);
      expect(saveToDraft).not.toHaveBeenCalled();
    });

    it.each([
      ["another tab writes it", () => (isActiveTab.current = false), {}],
      ["a picture is still uploading", () => {}, { paused: true }],
      ["it is published", () => {}, { enabled: false, isLoaded: true }]
    ])("saves nothing when %s", async (_, before, props) => {
      before();
      const { rerender, unmount } = openDraft(props);
      await advance(1000);
      rerender(edited);
      unmount();
      await advance(AUTOSAVE_COOLDOWN_MS);
      expect(saveToDraft).not.toHaveBeenCalled();
    });
  });

  it("does not try a cleared post again", async () => {
    let refuse: (e: Error) => void = () => undefined;
    saveToDraft.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    const { rerender } = renderHook(
      ({ resetKey, enabled }: { resetKey: number; enabled: boolean }) =>
        useDraftAutosave({ enabled, snapshot: SNAPSHOT, resetKey }),
      { initialProps: { resetKey: 0, enabled: true } }
    );
    await advance(AUTOSAVE_DEBOUNCE_MS);
    rerender({ resetKey: 1, enabled: false });
    await act(async () => refuse(new Error("network")));
    rerender({ resetKey: 1, enabled: true });
    await advance(AUTOSAVE_DEBOUNCE_MS - 1000);
    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  it("saves once the debounce window closes", async () => {
    renderAutosave({ title: "a title", content: "a body" });

    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  // Regression: the minimum-interval check used to `return` outright, which
  // discarded the save rather than deferring it. The next attempt could then
  // only come from a *further* edit plus another full debounce window, so an
  // edit made shortly after a save - and not followed by more typing - never
  // reached the server at all.
  it("defers a throttled save instead of dropping it", async () => {
    const { rerender } = renderAutosave({ title: "a title", content: "a body" });

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    // An edit landing inside the minimum interval, with no typing after it.
    rerender({ snapshot: { title: "a title", content: "a longer body" } });
    await advance(AUTOSAVE_DEBOUNCE_MS);

    // Still throttled, so nothing yet - but it must be queued, not lost.
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    await advance(AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(2);
  });

  // Responses are not guaranteed to return in send order, so a slow earlier
  // save can land after a newer one and overwrite the newer content on the
  // server - and then mark the newer content as already persisted.
  it("never puts two saves on the wire at once", async () => {
    let resolveFirst: (() => void) | undefined;
    saveToDraft.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        })
    );

    const { rerender } = renderAutosave({ title: "a title", content: "a body" });

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    // A later edit, well past the throttle window, while the first save is
    // still unresolved.
    rerender({ snapshot: { title: "a title", content: "a longer body" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    // Once it lands, the deferred save is free to go.
    await act(async () => {
      resolveFirst?.();
    });
    await advance(AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(2);
  });

  // The Open draft action flushes through this same engine rather than opening
  // its own mutation. If it wrote independently, a slow autosave already on the
  // wire could land *after* the flush, put older content back on the server and
  // in the drafts cache, and the composer would then navigate to read exactly
  // that stale copy.
  it("queues a user-initiated flush behind an autosave already on the wire", async () => {
    const order: string[] = [];
    let resolveAutosave: (() => void) | undefined;

    saveToDraft.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveAutosave = () => {
            order.push("autosave");
            resolve();
          };
        })
    );

    const { result } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ enabled: true, snapshot }),
      { initialProps: { snapshot: { title: "a title", content: "a body" } } }
    );

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    saveToDraft.mockImplementation(async () => {
      order.push("flush");
    });

    // Flush while the autosave is still unresolved.
    let flushed: Promise<unknown> | undefined;
    await act(async () => {
      flushed = result.current.flush();
    });

    // It must not have gone out yet - the autosave still owns the wire.
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAutosave?.();
      await flushed;
    });

    expect(saveToDraft).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["autosave", "flush"]);
  });

  // The created id arrives via setState, so it is a render behind. A write
  // queued straight after the create runs as a microtask, before React has
  // re-rendered, and would otherwise still be bound to `undefined` - taking the
  // create path a second time and leaving two drafts for one post.
  it("targets the draft the queued create just made, rather than creating another", async () => {
    const targets: (string | undefined)[] = [];
    let resolveCreate: ((id: string) => void) | undefined;

    saveToDraft.mockImplementationOnce(
      (options: { draftId?: string }) =>
        new Promise<string>((resolve) => {
          targets.push(options?.draftId);
          resolveCreate = (id: string) => resolve(id);
        })
    );
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return undefined;
    });

    const { result } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ enabled: true, snapshot }),
      { initialProps: { snapshot: { title: "a title", content: "a body" } } }
    );

    // Autosave takes the create path: no draft exists yet.
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(targets).toEqual([undefined]);

    // A manual save queues behind the still-unresolved create.
    let flushed: Promise<unknown> | undefined;
    await act(async () => {
      flushed = result.current.flush();
    });

    await act(async () => {
      resolveCreate?.("created-draft-id");
      await flushed;
    });

    // The queued write must update that draft, not create a second one.
    expect(targets).toEqual([undefined, "created-draft-id"]);

    // And it must report the update path, since useSaveDraftApi only redirects
    // from its create branch - the caller has to navigate itself.
    await expect(flushed).resolves.toEqual({
      draftId: "created-draft-id",
      created: false
    });
  });

  it("does not save again when nothing changed", async () => {
    const snapshot = { title: "a title", content: "a body" };
    const { rerender } = renderAutosave(snapshot);

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    rerender({ snapshot: { ...snapshot } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(saveToDraft).toHaveBeenCalledTimes(1);
  });

  // The breaker is what keeps a broken endpoint (drafts-add returning 406, say)
  // from being hit every debounce window for as long as the writer keeps
  // typing.
  it("backs off after repeated failures, then resumes once the cooldown elapses", async () => {
    saveToDraft.mockRejectedValue(new Error("drafts-add 406"));

    const { rerender } = renderAutosave({ title: "a title", content: "body 0" });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(1);

    for (let i = 1; i < AUTOSAVE_FAIL_THRESHOLD; i++) {
      rerender({ snapshot: { title: "a title", content: `body ${i}` } });
      await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    }
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD);

    // Breaker open: further edits are not sent at all.
    rerender({ snapshot: { title: "a title", content: "while backed off" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD);

    saveToDraft.mockResolvedValue(undefined);
    await advance(AUTOSAVE_COOLDOWN_MS);
    // What was written meanwhile, without another edit.
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD + 1);

    rerender({ snapshot: { title: "a title", content: "after the cooldown" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD + 2);
  });

  // inFlightRef only serialises one tab. Ordering between tabs is the draft
  // lock's job, so a user-initiated flush has to respect it too - otherwise an
  // inactive tab could overwrite whatever the tab holding the lock just stored.
  it("refuses a flush from a tab that does not hold the draft lock", async () => {
    isActiveTab.current = false;

    const { result } = renderHook(() =>
      useDraftAutosave({ enabled: true, snapshot: { title: "a title", content: "a body" } })
    );

    await expect(result.current.flush()).rejects.toThrow(/another tab/i);
    expect(saveToDraft).not.toHaveBeenCalled();
  });

  // The engine latched the created draft id and never let go, while clearAll
  // reset only publish state. Clearing the composer (or applying a template, or
  // publishing) therefore left the next post writing into the *previous* post's
  // draft - overwriting a post that the UI still claimed was safely auto-saved.
  it("drops the draft binding when the composer is cleared", async () => {
    const targets: (string | undefined)[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return targets.length === 1 ? "draft-for-post-a" : undefined;
    });

    const { rerender } = renderHook(
      ({ snapshot, resetKey }: { snapshot: Record<string, unknown>; resetKey: number }) =>
        useDraftAutosave({ enabled: true, snapshot, resetKey }),
      { initialProps: { snapshot: { title: "post A", content: "body A" }, resetKey: 0 } }
    );

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(targets).toEqual([undefined]);

    // Clear, then write a different post.
    rerender({ snapshot: { title: "post B", content: "body B" }, resetKey: 1 });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    // Post B must create its own draft, not overwrite post A's.
    expect(targets).toEqual([undefined, undefined]);
  });

  // Clearing the ref is not enough on its own: a create already on the wire
  // resolves afterwards and writes its id straight back, restoring the binding
  // to the post that was just cleared away - so the next post is saved over it
  // regardless. Every write is stamped with the generation it belongs to.
  it("does not let a create in flight during a clear restore the binding", async () => {
    const targets: (string | undefined)[] = [];
    let resolveCreate: ((id: string) => void) | undefined;

    saveToDraft.mockImplementationOnce((options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return new Promise<string>((resolve) => {
        resolveCreate = resolve;
      });
    });
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return undefined;
    });

    const { rerender } = renderHook(
      ({ snapshot, resetKey }: { snapshot: Record<string, unknown>; resetKey: number }) =>
        useDraftAutosave({ enabled: true, snapshot, resetKey }),
      { initialProps: { snapshot: { title: "post A", content: "body A" }, resetKey: 0 } }
    );

    // Post A's create goes out and stays unresolved.
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(targets).toEqual([undefined]);

    // Clear lands while it is still on the wire, then the create comes back.
    rerender({ snapshot: { title: "", content: "" }, resetKey: 1 });
    await act(async () => {
      resolveCreate?.("draft-for-post-a");
    });

    // Now write a different post.
    rerender({ snapshot: { title: "post B", content: "body B" }, resetKey: 1 });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    // Post B must create its own draft. Targeting draft-for-post-a here would
    // overwrite post A with post B.
    expect(targets).toEqual([undefined, undefined]);
  });

  // #2102: the draft a save created belongs to the account that was signed in.
  // Switching accounts with the composer open is a fresh start, like a clear: the
  // next account creates its own draft instead of writing into the first one's.
  it("starts a new draft for the next account after an account switch", async () => {
    const targets: (string | undefined)[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return targets.length === 1 ? "d1" : undefined;
    });
    const { result, rerender } = renderAutosave({ title: "a", content: "alice's post" });

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(result.current.draftId).toBe("d1");

    activeUsername.current = "bob";
    rerender({ snapshot: { title: "b", content: "bob's post" } });
    expect(result.current.draftId).toBeUndefined();
    expect(result.current.lastSaved).toBeNull();
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(targets).toEqual([undefined, undefined]);
  });

  // The composer still holds the text after a switch: it has to reach the new
  // account's own draft even when nothing is typed afterwards.
  it("saves the unchanged composer as the new account's draft after a switch", async () => {
    const targets: (string | undefined)[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return targets.length === 1 ? "d1" : "d2";
    });
    const snapshot = { title: "a", content: "the same text" };
    const { result, rerender } = renderAutosave(snapshot);
    await advance(AUTOSAVE_DEBOUNCE_MS);

    activeUsername.current = "bob";
    rerender({ snapshot });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(targets).toEqual([undefined, undefined]);
    expect(result.current.draftId).toBe("d2");
  });

  // The draft editor route supplies its own draft id: an account switch there must
  // not save untouched content into that draft on its own (tracked in #2105).
  it("does not re-save a route draft after an account switch with nothing typed", async () => {
    const calls: (string | undefined)[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      calls.push(`${activeUsername.current}:${options?.draftId}`);
      return undefined;
    });
    const snapshot = { title: "a", content: "route draft" };
    const { rerender } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ draftId: "route-1", enabled: true, snapshot }),
      { initialProps: { snapshot: { title: "a", content: "as it was loaded" } } }
    );
    rerender({ snapshot });
    await advance(AUTOSAVE_DEBOUNCE_MS);

    activeUsername.current = "bob";
    rerender({ snapshot });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(calls).toEqual(["alice:route-1"]);
  });

  // CodeRabbit (#2106): the failure breaker belongs to the binding that tripped
  // it. The next account's composer starts with a clean slate.
  it("does not carry the previous account's failure cooldown into the next account", async () => {
    saveToDraft.mockRejectedValue(new Error("drafts-add 406"));
    const { rerender } = renderAutosave({ title: "a", content: "body 0" });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    for (let i = 1; i < AUTOSAVE_FAIL_THRESHOLD; i++) {
      rerender({ snapshot: { title: "a", content: `body ${i}` } });
      await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    }
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD);

    saveToDraft.mockResolvedValue("d-bob");
    activeUsername.current = "bob";
    rerender({ snapshot: { title: "a", content: `body ${AUTOSAVE_FAIL_THRESHOLD - 1}` } });
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_FAIL_THRESHOLD + 1);
  });

  it("tries as often for the next account, also with the same text", async () => {
    saveToDraft.mockRejectedValue(new Error("offline"));
    const { rerender } = renderAutosave(SNAPSHOT);
    const hours = async () => {
      for (let i = 0; i < 60; i++) await advance(AUTOSAVE_COOLDOWN_MS);
    };
    await hours();
    expect(saveToDraft).toHaveBeenCalledTimes(AUTOSAVE_MAX_TRIES);
    activeUsername.current = "bob";
    rerender({ snapshot: { ...SNAPSHOT } });
    await hours();
    expect(saveToDraft).toHaveBeenCalledTimes(2 * AUTOSAVE_MAX_TRIES);
  });

  // Fable (#2106): a retry armed under the previous account must not fire into
  // the route's draft under the next one.
  it("drops a pending retry when the account changes on a route draft", async () => {
    const calls: string[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      calls.push(`${activeUsername.current}:${options?.draftId}`);
      return undefined;
    });
    const { rerender } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ draftId: "route-1", enabled: true, snapshot }),
      { initialProps: { snapshot: { title: "a", content: "one" } } }
    );
    await advance(AUTOSAVE_DEBOUNCE_MS);
    // An edit inside the minimum interval arms a retry. The composer memoizes its
    // snapshot, so unchanged content keeps the same object across the switch.
    const edited = { title: "a", content: "two" };
    rerender({ snapshot: edited });
    await advance(AUTOSAVE_DEBOUNCE_MS);

    activeUsername.current = "bob";
    rerender({ snapshot: edited });
    await advance(AUTOSAVE_MIN_INTERVAL_MS * 2);

    expect(calls).toEqual(["alice:route-1"]);
  });

  // #2105: an edit made inside the debounce window before a switch arms a
  // debounce under the previous account. It must not fire into the route's
  // draft under the next one.
  it("drops a debounce armed under the previous account on a route draft", async () => {
    const calls: string[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      calls.push(`${activeUsername.current}:${options?.draftId}`);
      return undefined;
    });
    const { rerender } = renderHook(
      ({ snapshot }: { snapshot: Record<string, unknown> }) =>
        useDraftAutosave({ draftId: "route-1", enabled: true, snapshot }),
      { initialProps: { snapshot: { title: "a", content: "as it was loaded" } } }
    );
    rerender({ snapshot: { title: "a", content: "one" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    const edited = { title: "a", content: "two" };
    rerender({ snapshot: edited });
    await advance(3_000);

    activeUsername.current = "bob";
    rerender({ snapshot: edited });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(calls).toEqual(["alice:route-1"]);
  });

  it("switching back does not resume writing into the first account's draft", async () => {
    const targets: (string | undefined)[] = [];
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return targets.length === 1 ? "d1" : undefined;
    });
    const { rerender } = renderAutosave({ title: "a", content: "one" });
    await advance(AUTOSAVE_DEBOUNCE_MS);

    activeUsername.current = "bob";
    rerender({ snapshot: { title: "a", content: "one" } });
    activeUsername.current = "alice";
    rerender({ snapshot: { title: "a", content: "two" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(targets).toEqual([undefined, undefined]);
  });

  // The first account's create can still be on the wire when the switch lands.
  // Its result must not bind the next account's composer to that draft, nor
  // report a save (the resume pointer is written from lastSaved).
  it("drops a create from the previous account that lands after the switch", async () => {
    const targets: (string | undefined)[] = [];
    let resolveCreate: ((id: string) => void) | undefined;
    saveToDraft.mockImplementationOnce((options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return new Promise<string>((resolve) => {
        resolveCreate = resolve;
      });
    });
    saveToDraft.mockImplementation(async (options: { draftId?: string }) => {
      targets.push(options?.draftId);
      return undefined;
    });
    const { result, rerender } = renderAutosave({ title: "a", content: "alice's post" });
    await advance(AUTOSAVE_DEBOUNCE_MS);

    activeUsername.current = "bob";
    rerender({ snapshot: { title: "a", content: "alice's post" } });
    await act(async () => {
      resolveCreate?.("d1");
    });

    expect(result.current.draftId).toBeUndefined();
    expect(result.current.lastSaved).toBeNull();

    rerender({ snapshot: { title: "b", content: "bob's post" } });
    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);
    expect(targets).toEqual([undefined, undefined]);
  });

  // A caller can hold a flush across an await - useOpenAutosavedDraft holds one
  // while it waits for image uploads. A clear during that wait must invalidate
  // the retained flush, or it reads the *new* generation, passes the stale-work
  // guard, and the caller then navigates to the previous draft over whatever the
  // composer holds now. Rejecting is what keeps the caller's catch effective.
  it("rejects a flush retained across a clear", async () => {
    const { result, rerender } = renderHook(
      ({ snapshot, resetKey }: { snapshot: Record<string, unknown>; resetKey: number }) =>
        useDraftAutosave({ enabled: true, snapshot, resetKey }),
      { initialProps: { snapshot: { title: "post A", content: "body A" }, resetKey: 0 } }
    );

    // Captured before the clear, the way a caller awaiting uploads holds it.
    const retainedFlush = result.current.flush;

    rerender({ snapshot: { title: "post B", content: "body B" }, resetKey: 1 });

    await expect(retainedFlush()).rejects.toThrow(/belonged to is gone/i);
    expect(saveToDraft).not.toHaveBeenCalled();
  });

  // Alice -> Bob -> Alice leaves the binding looking like Alice's again, but the
  // composer Alice's flush was made for is gone: it must still reject.
  it("rejects a flush retained across switching away and back", async () => {
    const { result, rerender } = renderAutosave({ title: "a", content: "alice's post" });
    const retainedFlush = result.current.flush;

    activeUsername.current = "bob";
    rerender({ snapshot: { title: "a", content: "alice's post" } });
    activeUsername.current = "alice";
    rerender({ snapshot: { title: "a", content: "alice's post" } });

    await expect(retainedFlush()).rejects.toThrow(/belonged to is gone/i);
    expect(saveToDraft).not.toHaveBeenCalled();
  });

  // The pre-save guard only covers a flush that was already stale when called.
  // A reset landing while the write is on the wire has to reject too: callers
  // navigate on any *fulfilled* flush and do not inspect the payload, so
  // resolving with an empty result still sent them to the previous draft.
  it("rejects a flush whose post is cleared while the write is in flight", async () => {
    let resolveSave: ((id: string | undefined) => void) | undefined;
    saveToDraft.mockImplementationOnce(
      () =>
        new Promise<string | undefined>((resolve) => {
          resolveSave = resolve;
        })
    );

    const { result, rerender } = renderHook(
      ({ snapshot, resetKey }: { snapshot: Record<string, unknown>; resetKey: number }) =>
        useDraftAutosave({ enabled: true, snapshot, resetKey }),
      { initialProps: { snapshot: { title: "post A", content: "body A" }, resetKey: 0 } }
    );

    // Attach the handler immediately so the rejection is never unhandled.
    const outcome: { error?: Error } = {};
    let settled: Promise<void> | undefined;
    await act(async () => {
      settled = result.current
        .flush()
        .then(() => undefined)
        .catch((err: Error) => {
          outcome.error = err;
        });
    });

    // Clear lands while the write is still unresolved.
    rerender({ snapshot: { title: "", content: "" }, resetKey: 1 });

    await act(async () => {
      resolveSave?.(undefined);
      await settled;
    });

    expect(outcome.error?.message).toMatch(/belonged to is gone/i);
  });

  // After a clear the composer is empty but the engine still knew a draft id,
  // and flush had no content guard - so Open draft, the action offered to
  // recover the auto-saved post, wrote an empty post over it instead.
  it("refuses to flush when there is nothing worth saving", async () => {
    const { result } = renderHook(() =>
      useDraftAutosave({ enabled: false, snapshot: { title: "", content: "" } })
    );

    await expect(result.current.flush()).rejects.toThrow(/nothing worth saving/i);
    expect(saveToDraft).not.toHaveBeenCalled();
  });

  it("stays quiet while another tab holds the draft", async () => {
    isActiveTab.current = false;
    renderAutosave({ title: "a title", content: "a body" });

    await advance(AUTOSAVE_DEBOUNCE_MS + AUTOSAVE_MIN_INTERVAL_MS);

    expect(saveToDraft).not.toHaveBeenCalled();
  });
});
