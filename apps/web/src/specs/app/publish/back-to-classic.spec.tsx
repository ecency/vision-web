import { PostBase } from "@/app/submit/_types";
import { NEW_POST_KEYS } from "@/app/submit/_hooks/new-post-storage";
import { PREFIX } from "@/utils/local-storage";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = PREFIX + "_local_draft";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const publishState = vi.hoisted(() => ({
  current: {
    title: "",
    content: "",
    tags: [] as string[],
    metaDescription: ""
  } as Record<string, unknown>
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push })
}));

vi.mock("@/features/shared", () => ({ error: toast }));
vi.mock("@/features/support-ecency", async () => ({
  ...(await vi.importActual<object>("@/features/support-ecency")),
  useSupportEcencySettingsQuery: () => ({ data: { beneficiary_percent: 5 } })
}));

vi.mock("@/app/publish/_hooks/use-publish-state", () => ({
  usePublishState: () => ({ isMetaDescriptionAuto: () => false, ...publishState.current })
}));

const { useBackToClassic } = await import("@/app/publish/_hooks/use-back-to-classic");

function stored(key: string) {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}
const readDraft = (): PostBase | undefined => stored(KEY);

// Regression: "back to classic editor" was a bare router.push, so the composer
// state - which lives only in memory - was dropped on the way out, and the
// classic editor restored whatever unrelated local draft it already had.
describe("useBackToClassic", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
    toast.mockClear();
    publishState.current = { title: "", content: "", tags: [], metaDescription: "" };
  });

  it("hands the composer post over to the classic editor", () => {
    publishState.current = {
      title: "Error 404: Title Not Found",
      content: "Smoke'em if you got'em!",
      tags: ["photofeed", "bnwphotography"],
      metaDescription: "a summary"
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());

    expect(readDraft()).toEqual({
      title: "Error 404: Title Not Found",
      tags: ["photofeed", "bnwphotography"],
      body: "Smoke'em if you got'em!",
      description: "a summary"
    });
    expect(push).toHaveBeenCalledWith("/submit");
  });

  it("hands over a body written before any title", () => {
    publishState.current = {
      title: "",
      content: "had written something to follow that up",
      tags: [],
      metaDescription: ""
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());

    expect(readDraft()).toEqual({
      title: "",
      tags: [],
      body: "had written something to follow that up",
      description: ""
    });
  });

  it("hands over the settings of the post, too", () => {
    const beneficiaries = [{ account: "coauthor", weight: 5000 }];
    const endTime = new Date("2027-02-01T10:00:00.000Z");
    publishState.current = {
      title: "t",
      content: "b",
      tags: ["hive-125125"],
      metaDescription: "",
      reward: "dp",
      beneficiaries,
      schedule: new Date("2027-01-10T10:00:00.000Z"),
      isReblogToCommunity: true,
      isSupportSettled: true,
      poll: { title: "Tea?", choices: ["yes", "no"], endTime }
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());

    expect(stored(NEW_POST_KEYS.reward)).toBe("dp");
    expect(stored(NEW_POST_KEYS.beneficiaries)).toEqual(beneficiaries);
    expect(stored(NEW_POST_KEYS.schedule)).toBe("2027-01-10T10:00:00.000Z");
    expect(stored(NEW_POST_KEYS.reblog)).toBe(true);
    expect(stored(NEW_POST_KEYS.supportEcencySettled)).toBe(true);
    expect(stored(NEW_POST_KEYS.poll)).toEqual({
      title: "Tea?",
      choices: ["yes", "no"],
      endTime: endTime.toISOString()
    });
  });

  it("leaves nothing of an earlier classic post in the settings", () => {
    for (const key of Object.values(NEW_POST_KEYS)) {
      if (key !== KEY) localStorage.setItem(key, JSON.stringify("earlier"));
    }
    publishState.current = { title: "t", content: "b", tags: [], metaDescription: "" };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());
    act(() => result.current.confirmHandOver());

    expect(Object.values(NEW_POST_KEYS).filter((key) => stored(key) === "earlier")).toEqual([]);
  });

  it("leaves an existing classic draft alone when the composer is empty", () => {
    const existing: PostBase = {
      title: "a post in progress",
      tags: ["hive"],
      body: "already being written over there",
      description: null
    };
    localStorage.setItem(KEY, JSON.stringify(existing));

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());

    expect(readDraft()).toEqual(existing);
    expect(push).toHaveBeenCalledWith("/submit");
  });

  // The classic local draft is the ONLY copy of an unsaved /submit post - no
  // server draft sits behind it - so replacing it needs consent. Guarding only
  // on "does the composer have content" covered the empty-composer case and
  // nothing else, while the comment claimed it protected the post over there.
  it("asks before replacing an unsaved classic post, and leaves it intact until then", () => {
    const existing: PostBase = {
      title: "a post in progress",
      tags: ["hive"],
      body: "already being written over there",
      description: null
    };
    localStorage.setItem(KEY, JSON.stringify(existing));
    publishState.current = {
      title: "composer post",
      content: "composer body",
      tags: [],
      metaDescription: ""
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());

    expect(result.current.conflict).toBe(true);
    expect(readDraft()).toEqual(existing);
    expect(push).not.toHaveBeenCalled();
  });

  describe("with a post in the classic editor that has no text yet", () => {
    const SUPPORT = { account: "ecency", weight: 500 };
    /** What the classic editor stores by itself. */
    const untouched = {
      reward: "default",
      beneficiaries: [SUPPORT],
      description: null,
      schedule: null,
      reblog: false,
      supportEcencySettled: true,
      localDraft: { title: "", tags: [], body: "", description: null }
    };
    function handOver(settings: object) {
      for (const [name, value] of Object.entries({ ...untouched, ...settings })) {
        const key = NEW_POST_KEYS[name as keyof typeof NEW_POST_KEYS];
        localStorage.setItem(key, JSON.stringify(value));
      }
      publishState.current = { title: "t", content: "b", tags: [], metaDescription: "" };
      const { result } = renderHook(() => useBackToClassic());
      act(() => result.current.backToClassic());
      return result.current.conflict;
    }

    it.each([
      ["reward", { reward: "sp" }],
      ["beneficiaries", { beneficiaries: [SUPPORT, { account: "coauthor", weight: 5000 }] }],
      ["share for Ecency", { beneficiaries: [{ ...SUPPORT, weight: 2500 }] }],
      ["description", { description: "A summary" }],
      ["date", { schedule: "2027-01-10T10:00:00.000Z" }],
      ["reblog", { reblog: true }],
      ["poll", { poll: { title: "Tea?", choices: ["yes", "no"] } }],
      ["unfinished poll", { pollForm: { title: "Tea?", choices: ["yes"] } }],
      ["tags", { localDraft: { title: "", tags: ["travel"], body: "", description: null } }]
    ])("asks before it replaces the %s set there", (_name, settings) => {
      expect(handOver(settings)).toBe(true);
      expect(push).not.toHaveBeenCalled();
    });

    it("does not ask when nothing was set", () => {
      expect(handOver({})).toBe(false);
      expect(push).toHaveBeenCalledWith("/submit");
    });
  });

  describe("when the browser has no room for the post", () => {
    const earlier = {
      localDraft: { title: "earlier", tags: ["hive"], body: "written there", description: null },
      reward: "sp",
      beneficiaries: [{ account: "coauthor", weight: 5000 }]
    };
    const storage = () => Object.fromEntries(Object.entries(localStorage));

    // The text of the post is stored first, and there may be room for it, but not for the rest.
    it.each([0, 1, 2])("stays here and loses nothing (%s stored)", (stored) => {
      for (const [name, value] of Object.entries(earlier)) {
        const key = NEW_POST_KEYS[name as keyof typeof NEW_POST_KEYS];
        localStorage.setItem(key, JSON.stringify(value));
      }
      const before = storage();
      publishState.current = {
        title: "t",
        content: "b",
        tags: [],
        metaDescription: "",
        reward: "dp",
        beneficiaries: [],
        poll: { title: "Tea?" }
      };
      const { result } = renderHook(() => useBackToClassic());
      act(() => result.current.backToClassic());

      const setItem = Storage.prototype.setItem;
      let left = stored;
      const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
        this: Storage,
        key,
        value
      ) {
        // What was there a moment ago has room again.
        if (before[key] !== value && left-- <= 0) {
          throw new DOMException("Storage is full", "QuotaExceededError");
        }
        setItem.call(this, key, value);
      });
      act(() => result.current.confirmHandOver());
      full.mockRestore();

      expect(storage()).toEqual(before);
      expect(push).not.toHaveBeenCalled();
      expect(toast.mock.calls).toEqual([["publish.classic-handoff-failed"]]);
    });
  });

  it("keeps the classic post when the replacement is declined", () => {
    const existing: PostBase = {
      title: "a post in progress",
      tags: ["hive"],
      body: "already being written over there",
      description: null
    };
    localStorage.setItem(KEY, JSON.stringify(existing));
    publishState.current = {
      title: "composer post",
      content: "composer body",
      tags: [],
      metaDescription: ""
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());
    act(() => result.current.cancelHandOver());

    expect(result.current.conflict).toBe(false);
    expect(readDraft()).toEqual(existing);
    expect(push).not.toHaveBeenCalled();
  });

  it("replaces the classic post once the replacement is confirmed", () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ title: "old", tags: [], body: "old body", description: null })
    );
    publishState.current = {
      title: "composer post",
      content: "composer body",
      tags: ["photofeed"],
      metaDescription: "summary"
    };

    const { result } = renderHook(() => useBackToClassic());
    act(() => result.current.backToClassic());
    act(() => result.current.confirmHandOver());

    expect(readDraft()).toEqual({
      title: "composer post",
      tags: ["photofeed"],
      body: "composer body",
      description: "summary"
    });
    expect(push).toHaveBeenCalledWith("/submit");
  });
});
