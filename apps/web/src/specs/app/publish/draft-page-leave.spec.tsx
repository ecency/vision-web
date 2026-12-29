import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";


const h = vi.hoisted(() => ({
  pathname: "/publish/drafts/d1",
  id: "d1",
  username: "alice" as string | undefined,
  drafts: [] as any[],
  readDrafts: undefined as undefined | (() => Promise<any[]>),
  updateDraft: vi.fn(),
  addDraft: vi.fn(),
  bar: undefined as any,
  validate: undefined as any,
  state: undefined as any,
  warning: undefined as any,
  replace: vi.fn(),
  push: vi.fn()
}));

vi.mock("uuid", () => {
  let n = 0;
  return { v4: () => `uuid-${++n}` };
});
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useParams: () => ({ id: h.id }),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: h.push, replace: h.replace })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: () => "code",
  ensureValidToken: async () => "code"
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({
    activeUser: h.username ? { username: h.username } : null,
    username: h.username
  })
}));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => h.username }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn() }) },
  addDraft: h.addDraft,
  updateDraft: h.updateDraft,
  getDraftsQueryOptions: (username: string) => ({
    queryKey: ["posts", "drafts", username],
    queryFn: async () => h.readDrafts?.() ?? h.drafts
  }),
  getAccountFullQueryOptions: (name: string) => ({
    queryKey: ["account", name],
    queryFn: async () => ({ name, profile: {} })
  }),
  getSupportSettingsQueryOptions: (name: string) => ({
    queryKey: ["support", name],
    queryFn: async () => ({ beneficiary_percent: 0, curation_percent: 0 })
  })
}));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => null }));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null, error: vi.fn() }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));
vi.mock("@/app/publish/_hooks/use-publish-editor", () => ({
  usePublishEditor: () => ({ editor: null, setEditorContent: () => undefined })
}));
vi.mock("@/app/publish/_components", async () => {
  const { usePublishState } = await import("@/app/publish/_hooks/use-publish-state");
  return {
    PublishOnboarding: () => null,
    PublishModeHeader: () => null,
    PublishEditor: () => {
      h.state = usePublishState();
      return null;
    },
    PublishActionBar: (props: any) => {
      h.bar = props;
      return null;
    },
    PublishValidatePost: (props: any) => {
      h.validate = props;
      h.state = usePublishState();
      return null;
    },
    PublishMultiTabWarning: (props: any) => {
      h.warning = props;
      return null;
    }
  };
});
vi.mock("@/app/publish/_components/publish-dropped-markup-warning", () => ({
  PublishDroppedMarkupWarning: () => null
}));
vi.mock("@/app/publish/_components/publish-editor-html-warning", () => ({
  PublishEditorHtmlWarning: () => null
}));
vi.mock("@/app/publish/_components/publish-success-state", () => ({
  PublishSuccessState: () => null
}));

import Layout from "@/app/publish/layout";
import DraftPage from "@/app/publish/drafts/[id]/_page";

const draft = (body: string, extra: object = {}) => ({
  _id: "d1",
  title: "Title",
  body,
  tags: "photo walk",
  tags_arr: ["photo", "walk"],
  timestamp: Date.now(),
  meta: { beneficiaries: [], rewardType: "default", image: [], ...extra }
});

const tick = (ms = 60) =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));

const show = () => {
  h.state = undefined;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (page: ReactNode) => (
    <QueryClientProvider client={client}>
      <Layout>{page}</Layout>
    </QueryClientProvider>
  );
  return { view: render(tree(<DraftPage key="d1" />)), tree };
};

const open = async () => {
  const { view, tree } = show();
  await waitFor(() => expect(h.state?.title).toBe("Title"));
  return {
    ...view,
    leave: async () => {
      h.pathname = "/publish";
      view.rerender(tree(<div key="other" />));
      await tick();
    }
  };
};

beforeEach(() => {
  h.pathname = "/publish/drafts/d1";
  h.username = "alice";
  h.drafts = [draft("Old body of the draft")];
  h.updateDraft.mockReset().mockImplementation(async (_c, id, title, body) => ({
    drafts: h.drafts.map((d) => (d._id === id ? { ...d, title, body } : d))
  }));
  h.addDraft.mockReset();
  h.readDrafts = undefined;
  localStorage.clear();
});

const sent = () => h.updateDraft.mock.calls.map(([, id, title, body, tags]) => ({ id, title, body, tags }));

describe("leaving the page of a draft", () => {
  it("saves the last edits from the editor", async () => {
    const page = await open();
    act(() => h.state.setContent("Old body of the draft and more"));
    await page.leave();
    expect(sent()).toEqual([
      expect.objectContaining({ id: "d1", body: "Old body of the draft and more" })
    ]);
  });

  it("saves them from the last step too, with what was set there", async () => {
    const page = await open();
    act(() => h.state.setContent("Old body of the draft and more"));
    act(() => h.bar.onPublish());
    act(() => h.state.setTags(["photo", "walk", "river"]));
    await page.leave();
    expect(sent()).toEqual([
      expect.objectContaining({
        body: "Old body of the draft and more",
        tags: expect.stringContaining("river")
      })
    ]);
  });

  it("saves nothing once the post is published, and nothing when nothing changed", async () => {
    const page = await open();
    act(() => h.state.setContent("Old body of the draft and more"));
    act(() => h.bar.onPublish());
    act(() => h.validate.onSuccess("published", { title: "Title", author: "alice", permlink: "p", category: "c" }));
    await page.leave();
    expect(sent()).toEqual([]);
  });
});

it("a draft that could not be read is not called gone, and can be asked for again", async () => {
  h.readDrafts = async () => {
    throw new Error("Failed to fetch drafts: 502");
  };
  show();

  const again = await screen.findByText("g.try-again");
  expect(screen.getByText("g.list-load-failed")).toBeTruthy();
  expect(screen.queryByText("publish.no-draft-title")).toBeNull();

  h.readDrafts = undefined;
  fireEvent.click(again);
  await waitFor(() => expect(h.state?.title).toBe("Title"));
  expect(screen.queryByText("g.list-load-failed")).toBeNull();
});
