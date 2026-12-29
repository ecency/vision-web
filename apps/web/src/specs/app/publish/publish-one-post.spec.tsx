import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What belongs to one post in the composer: it follows the post through its steps and does not
// reach the next one.

const h = vi.hoisted(() => ({ pathname: "/publish" }));
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: () => "code"
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: (name: string) => ({
    queryKey: ["account", name],
    queryFn: async () => ({
      name,
      profile: name === "hive-111111" ? { beneficiary: { account: name, weight: 2000 } } : {}
    })
  }),
  getSupportSettingsQueryOptions: (name: string) => ({
    queryKey: ["support", name],
    queryFn: async () => ({ beneficiary_percent: 5, curation_percent: 0 })
  })
}));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => <nav /> }));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/app/publish/_components", () => ({ PublishOnboarding: () => null }));

import Layout from "@/app/publish/layout";
import { usePublishBeneficiaries } from "@/app/publish/_hooks/use-publish-beneficiaries";
import { usePublishState } from "@/app/publish/_hooks/use-publish-state";

let state: ReturnType<typeof usePublishState> & {
  setStep: (step: "loading" | "edit" | "validation") => void;
};
/** A page of the composer: its steps come and go, the page stays. */
function Page({ first = "edit" as "loading" | "edit" }) {
  const [step, setStep] = useState<"loading" | "edit" | "validation">(first);
  usePublishBeneficiaries(step !== "loading");
  state = { ...usePublishState(), setStep };
  return null;
}
const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
const shares = () => state.beneficiaries.map(({ account, weight }) => `${account} ${weight}`);

const open = (first?: "loading") => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (page: React.ReactNode) => (
    <QueryClientProvider client={client}>
      <Layout>{page}</Layout>
    </QueryClientProvider>
  );
  const view = render(tree(<Page key={h.pathname} first={first} />));
  return {
    ...view,
    goTo: (pathname: string) => {
      h.pathname = pathname;
      view.rerender(tree(<Page key={pathname} />));
    }
  };
};

beforeEach(() => {
  h.pathname = "/publish";
  localStorage.clear();
});

describe("the shares of a post", () => {
  it("the support share its author removed does not come back after a look at the last step", async () => {
    open();
    await tick();
    expect(shares()).toEqual(["ecency 500"]);
    act(() => state.setBeneficiaries([]));
    act(() => state.setStep("validation"));
    await tick();
    act(() => state.setStep("edit"));
    await tick();
    expect(shares()).toEqual([]);
  });

  it("the next post in the same composer gets it again", async () => {
    open();
    await tick();
    act(() => state.setBeneficiaries([]));
    await tick();
    act(() => state.clearAll());
    await tick();
    expect(shares()).toEqual(["ecency 500"]);
  });

  it("a draft keeps the shares it was saved with", async () => {
    h.pathname = "/publish/drafts/d1";
    open("loading");
    await tick();
    expect(shares()).toEqual([]);
    act(() => {
      state.clearAll();
      state.setBeneficiaries([{ account: "bob", weight: 1000 }]);
      state.setIsSupportSettled(true);
      state.setStep("edit");
    });
    await tick();
    expect(shares()).toEqual(["bob 1000"]);
  });

  it.each([
    ["the blog", ["art"]],
    ["another community", ["hive-222222", "art"]]
  ])("a community that is left for %s in the last step takes no share", async (_, tags) => {
    open();
    act(() => state.setTags(["hive-111111", "art"]));
    await tick();
    expect(shares()).toContain("hive-111111 2000");
    act(() => state.setStep("validation"));
    act(() => state.setTags(tags));
    await tick();
    expect(shares()).toEqual(["ecency 500"]);
  });

  it("a community picked in the last step gets its share", async () => {
    open();
    act(() => state.setStep("validation"));
    act(() => state.setTags(["hive-111111", "art"]));
    await tick();
    expect(shares()).toContain("hive-111111 2000");
  });
});

describe("a new post", () => {
  it.each(["/publish/entry/@alice/old-post", "/publish/drafts/d1"])(
    "started from %s is empty",
    async (pathname) => {
      h.pathname = pathname;
      const page = open();
      act(() => {
        state.setTitle("Old post");
        state.setContent("Old body");
        state.setTags(["old"]);
        state.setReward("dp");
        state.setSelectedThumbnail("https://i.ecency.com/old.png");
        state.createDefaultPoll();
      });
      await tick();
      expect(state.poll).toBeTruthy();
      page.goTo("/publish");
      expect(state).toMatchObject({ title: "", content: "", tags: [], reward: "default" });
      expect(state.selectedThumbnail).toBe("");
      expect(state.poll).toBeUndefined();
    }
  );

  it("holds what the import page read for it", async () => {
    h.pathname = "/publish/import";
    const page = open();
    act(() => state.setTitle("Imported"));
    page.goTo("/publish");
    expect(state.title).toBe("Imported");
  });

  it("has no poll of a post that was left", async () => {
    const page = open();
    act(() => state.createDefaultPoll());
    await tick();
    expect(state.poll).toBeTruthy();
    page.unmount();
    open();
    expect(state.poll).toBeUndefined();
  });
});

describe("the picture on top", () => {
  const picture = (name: string) => `text ![](https://i.ecency.com/${name}.png)`;
  const url = (name: string) => `https://i.ecency.com/${name}.png`;

  it("is chosen again when the one the page chose is deleted", async () => {
    open();
    act(() => state.setContent(picture("wrong")));
    expect(state.selectedThumbnail).toBe(url("wrong"));
    act(() => state.setContent(picture("right")));
    expect(state.selectedThumbnail).toBe(url("right"));
    expect(state.thumbnails).toEqual([url("right")]);
    act(() => state.setContent("only text"));
    expect(state.selectedThumbnail).toBe("");
    expect(state.thumbnails).toEqual([]);
  });

  it("is chosen again also in a draft that was saved with it", async () => {
    open();
    const saved = [url("wrong"), url("other"), "https://img.youtube.com/vi/x/0.jpg"];
    const body = `${picture("wrong")} ${picture("other")}`;
    act(() => {
      state.setContent(body);
      state.loadImages(saved, body);
    });
    expect(state.selectedThumbnail).toBe(url("wrong"));
    expect(state.thumbnails).toHaveLength(3);
    act(() => state.setContent(picture("other")));
    expect(state.thumbnails).toEqual([saved[2], url("other")]);
    expect(state.selectedThumbnail).toBe(saved[2]);
  });

  it("stays in a draft whose author chose another than the first", async () => {
    open();
    const body = `${picture("one")} ${picture("two")}`;
    act(() => {
      state.setContent(body);
      state.loadImages([url("two"), url("one")], body);
    });
    act(() => state.setContent(picture("one")));
    expect(state.selectedThumbnail).toBe(url("two"));
  });

  it("is chosen again also when its address was saved the way HTML writes it", async () => {
    open();
    const address = "https://images.ecency.com/p/abc?mode=fit&amp;width=9";
    const body = `<img src="${address}">`;
    act(() => {
      state.setContent(body);
      state.loadImages([address], body);
    });
    expect(state.selectedThumbnail).toBe("https://images.ecency.com/p/abc?mode=fit&width=9");
    expect(state.thumbnails).toEqual([state.selectedThumbnail]);
    act(() => state.setContent("only text"));
    expect(state.selectedThumbnail).toBe("");
  });

  it("stays while another one is put in front of it", async () => {
    open();
    act(() => state.setContent(picture("one")));
    act(() => state.setContent(`${picture("two")} ${picture("one")}`));
    expect(state.selectedThumbnail).toBe(url("one"));
  });

  it("stays when its author chose it, also one that is not in the text", async () => {
    open();
    act(() => state.setContent(`${picture("one")} ${picture("two")}`));
    act(() => state.setSelectedThumbnail(url("two")));
    act(() => state.setContent(picture("one")));
    expect(state.selectedThumbnail).toBe(url("two"));
    expect(state.thumbnails).toContain(url("two"));
  });

  it("stays when its author chose the one that the page had chosen", async () => {
    open();
    act(() => state.setContent(`${picture("one")} ${picture("two")}`));
    act(() => state.setSelectedThumbnail(url("two")));
    act(() => state.setSelectedThumbnail(url("one")));
    act(() => state.setContent(picture("two")));
    expect(state.selectedThumbnail).toBe(url("one"));
    expect(state.thumbnails).toContain(url("one"));
  });
});
