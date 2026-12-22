import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook } from "@testing-library/react";
import React, { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entry } from "@/entities";

// An edit is broadcast under the signed-in name, so the editor opens only for
// the post's own author, also after the account is switched on the page.
const h = vi.hoisted(() => ({ username: "alice" as string | undefined, broadcast: vi.fn() }));
const POST = {
  author: "alice",
  permlink: "a-post",
  category: "travel",
  title: "A post",
  body: "The old body.",
  json_metadata: { tags: ["travel"] }
} as unknown as Entry;

vi.mock("next/navigation", () => ({
  useParams: () => ({ author: "%40alice", permlink: "a-post" }),
  useRouter: () => ({ push: vi.fn() })
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({
    username: h.username,
    activeUser: h.username ? { username: h.username } : null,
    isLoading: false
  })
}));
vi.mock("@/core/hooks/use-active-username", () => ({ useActiveUsername: () => h.username }));
vi.mock("@/app/publish/_components", () => ({
  PublishEditor: () => <div data-testid="editor" />,
  PublishModeHeader: () => null
}));
vi.mock("@/app/publish/_components/publish-editor-html-warning", () => ({ PublishEditorHtmlWarning: () => null }));
vi.mock("@/app/publish/entry/[author]/[permlink]/_components", () => ({
  PublishEntryActionBar: () => null,
  PublishEntryLoadingPost: () => null,
  PublishEntryNoPost: ({ hint }: { hint?: string }) => <div data-testid="no-post">{hint}</div>,
  PublishEntrySuccessState: () => null,
  PublishEntryValidateEdit: () => null
}));
vi.mock("@/app/publish/_hooks", () => {
  const noop = () => undefined;
  return {
    usePublishEditor: () => ({ editor: null, setEditorContent: noop }),
    usePublishState: () => ({
      setTitle: noop, setContent: noop, setTags: noop, loadMetaDescription: noop, setSelectedThumbnail: noop,
      setLocation: noop, setEntryImages: noop, setPoll: noop, clearAll: noop
    })
  };
});
vi.mock("@/app/submit/_hooks", () => ({
  useEntryDetector: (_a: string, _p: string, onLoad: (e: unknown) => void) => {
    React.useEffect(() => {
      onLoad(POST);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  }
}));
vi.mock("@/features/polls", () => ({ useEntryPollExtractor: () => undefined }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn(async () => undefined) }) }
}));
vi.mock("@/api/sdk-mutations", () => ({ useCommentMutation: () => ({ mutateAsync: h.broadcast }) }));
vi.mock("@/api/mutations/validate-post-updating", () => ({
  useValidatePostUpdating: () => ({ mutateAsync: vi.fn(async () => undefined) })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { useUpdateEntry: () => ({ updateEntryQueryData: vi.fn() }) }
}));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));
vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry: { captureMessage: vi.fn(), captureException: vi.fn() } }));

import EditPage from "@/app/publish/entry/[author]/[permlink]/_page";
import { usePostEdit } from "@/app/publish/entry/[author]/[permlink]/_hooks/use-post-edit";
import { useUpdateApi } from "@/app/submit/_api/update";

const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  h.username = "alice";
  h.broadcast.mockReset();
});

describe("the edit page", () => {
  it("opens for the author, and closes when another account is switched to", () => {
    const view = render(<EditPage />);
    expect(view.queryByTestId("editor")).not.toBeNull();

    h.username = "bob";
    view.rerender(<EditPage />);
    expect(view.queryByTestId("editor")).toBeNull();
    expect(view.getByTestId("no-post").textContent).toBe("publish.edit-other-author");

    h.username = "alice";
    view.rerender(<EditPage />);
    expect(view.queryByTestId("editor")).not.toBeNull();
  });

  it("stays closed while nobody is signed in", () => {
    h.username = undefined;
    const view = render(<EditPage />);
    expect(view.queryByTestId("editor")).toBeNull();
    expect(view.queryByTestId("no-post")).not.toBeNull();
  });
});

const edit = { title: "A post", tags: ["travel"], body: "The new body." };
const PATHS: Array<[string, () => () => Promise<unknown>]> = [
  [
    "publish page",
    () => {
      const { result } = renderHook(() => usePostEdit(POST), { wrapper });
      return () => result.current.mutateAsync(edit);
    }
  ],
  [
    "classic editor",
    () => {
      const { result } = renderHook(() => useUpdateApi(vi.fn()), { wrapper });
      return () => result.current.mutateAsync({ ...edit, description: null, editingEntry: POST });
    }
  ]
];

describe.each(PATHS)("an edit sent from the %s", (_name, mountEditor) => {
  it("is not broadcast under another account's name", async () => {
    h.username = "bob";
    const send = mountEditor();
    await act(async () => {
      await send().catch(() => undefined);
    });
    expect(h.broadcast).not.toHaveBeenCalled();
  });

  it("is broadcast for the author", async () => {
    const send = mountEditor();
    await act(async () => {
      await send().catch(() => undefined);
    });
    expect(h.broadcast).toHaveBeenCalledTimes(1);
  });
});
