import { useAdvancedManager } from "@/app/submit/_hooks/advanced-manager";
import { forgetStoredNewPost, NEW_POST_KEYS } from "@/app/submit/_hooks/new-post-storage";
import { PREFIX } from "@/utils/local-storage";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

// Regression: react-use's useLocalStorage memoizes its setter against the
// state captured on the first render, so functional updates used to run
// against the mount-time snapshot and silently drop rows added since mount
// (e.g. a draft's beneficiaries replaced by just the injected ecency row).
// useAdvancedManager now resolves updaters against the latest value.
describe("useAdvancedManager beneficiaries setter", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("applies a functional update to the latest list, not the mount snapshot", () => {
    const { result } = renderHook(() => useAdvancedManager());

    act(() => {
      result.current.setBeneficiaries([{ account: "bob", weight: 1000 }]);
    });
    act(() => {
      result.current.setBeneficiaries((prev) => [...prev, { account: "ecency", weight: 500 }]);
    });

    expect(result.current.beneficiaries).toEqual([
      { account: "bob", weight: 1000 },
      { account: "ecency", weight: 500 }
    ]);
  });

  it("chains functional updates issued within the same commit", () => {
    const { result } = renderHook(() => useAdvancedManager());

    act(() => {
      result.current.setBeneficiaries((prev) => [...prev, { account: "bob", weight: 1000 }]);
      result.current.setBeneficiaries((prev) => [...prev, { account: "ecency", weight: 500 }]);
    });

    expect(result.current.beneficiaries).toEqual([
      { account: "bob", weight: 1000 },
      { account: "ecency", weight: 500 }
    ]);
  });

  it("keeps working across a remount with a persisted list", () => {
    const first = renderHook(() => useAdvancedManager());
    act(() => {
      first.result.current.setBeneficiaries([{ account: "bob", weight: 1000 }]);
    });
    first.unmount();

    const second = renderHook(() => useAdvancedManager());
    expect(second.result.current.beneficiaries).toEqual([{ account: "bob", weight: 1000 }]);

    act(() => {
      second.result.current.setBeneficiaries((prev) => [
        ...prev,
        { account: "ecency", weight: 500 }
      ]);
    });

    expect(second.result.current.beneficiaries).toEqual([
      { account: "bob", weight: 1000 },
      { account: "ecency", weight: 500 }
    ]);
    expect(JSON.parse(localStorage.getItem(PREFIX + "_sa_b") ?? "[]")).toEqual([
      { account: "bob", weight: 1000 },
      { account: "ecency", weight: 500 }
    ]);
  });
});

// The stored settings are the unsaved new post's. A draft or an edited post opened in
// between carries its own, which must neither reach the next new post nor wipe these.
describe("useAdvancedManager outside the new post page", () => {
  const settle = (persist: boolean) => renderHook(() => useAdvancedManager(persist));

  beforeEach(() => {
    localStorage.clear();
    const { result, unmount } = settle(true);
    act(() => {
      result.current.setBeneficiaries([{ account: "bob", weight: 1000 }]);
      result.current.setReward("sp");
    });
    unmount();
  });

  it("starts a draft without the new post's settings and keeps the draft's to itself", () => {
    const draft = settle(false);
    expect(draft.result.current.beneficiaries).toEqual([]);
    expect(draft.result.current.reward).toBe("default");

    act(() => {
      draft.result.current.setBeneficiaries([{ account: "eve", weight: 5000 }]);
      draft.result.current.setBeneficiaries((prev) => [...prev, { account: "mia", weight: 1 }]);
      draft.result.current.setReward("dp");
      draft.result.current.setSchedule("2027-01-01T00:00:00Z");
    });
    expect(draft.result.current.beneficiaries.map((b) => b.account)).toEqual(["eve", "mia"]);
    expect(draft.result.current.reward).toBe("dp");
    draft.unmount();

    const next = settle(true).result.current;
    expect(next.beneficiaries).toEqual([{ account: "bob", weight: 1000 }]);
    expect(next.reward).toBe("sp");
    expect(next.schedule ?? null).toBeNull();
  });

  it("keeps the new post's settings when a draft is cleared after publishing", () => {
    const draft = settle(false);
    act(() => draft.result.current.clearAdvanced());
    expect(draft.result.current.reward).toBe("default");
    draft.unmount();

    expect(settle(true).result.current.beneficiaries).toEqual([{ account: "bob", weight: 1000 }]);
  });
});

describe("a new post saved as a draft", () => {
  it("leaves nothing for the next new post", () => {
    localStorage.clear();
    localStorage.setItem(NEW_POST_KEYS.localDraft, JSON.stringify({ title: "t", body: "b" }));
    localStorage.setItem(NEW_POST_KEYS.poll, "{}");
    // Typed into the dialog, see PollsManager.
    localStorage.setItem(`${NEW_POST_KEYS.poll}_form`, "{}");
    localStorage.setItem("unrelated", "1");
    const { result, unmount } = renderHook(() => useAdvancedManager(true));
    act(() => result.current.setBeneficiaries([{ account: "bob", weight: 1000 }]));

    forgetStoredNewPost();
    unmount();

    expect(localStorage.getItem(NEW_POST_KEYS.localDraft)).toBeNull();
    expect(localStorage.getItem(NEW_POST_KEYS.poll)).toBeNull();
    expect(localStorage.getItem(`${NEW_POST_KEYS.poll}_form`)).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("1");
    expect(renderHook(() => useAdvancedManager(true)).result.current.beneficiaries).toEqual([]);
  });
});
