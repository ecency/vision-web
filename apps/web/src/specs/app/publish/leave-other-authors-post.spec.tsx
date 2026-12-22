import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import type { Entry } from "@/entities";

// The publish layout keeps one state for every page under it. Leaving another
// author's post must not take its text into the reader's own new post.
const POST = {
  author: "alice",
  permlink: "p",
  title: "Alice's title",
  body: "Alice's text",
  json_metadata: { tags: ["travel"] }
} as unknown as Entry;

vi.mock("next/navigation", () => ({
  useParams: () => ({ author: "%40alice", permlink: "p" }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/"
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ username: "bob", activeUser: { username: "bob" } })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/app/publish/_components", () => ({ PublishEditor: () => null, PublishModeHeader: () => null }));
vi.mock("@/app/publish/_components/publish-editor-html-warning", () => ({ PublishEditorHtmlWarning: () => null }));
vi.mock("@/app/publish/_hooks", async () => ({
  ...(await vi.importActual<object>("@/app/publish/_hooks/use-publish-state")),
  usePublishEditor: () => ({ editor: null, setEditorContent: () => undefined })
}));
vi.mock("@/app/publish/entry/[author]/[permlink]/_components", async () => ({
  ...(await vi.importActual<object>("@/app/publish/entry/[author]/[permlink]/_components/publish-entry-no-post")),
  PublishEntryActionBar: () => null,
  PublishEntryLoadingPost: () => null,
  PublishEntrySuccessState: () => null,
  PublishEntryValidateEdit: () => null
}));
vi.mock("@/app/submit/_hooks", () => ({
  useEntryDetector: (_a: string, _p: string, onLoad: (entry: Entry) => void) => {
    React.useEffect(() => {
      onLoad(POST);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
  }
}));
vi.mock("@/features/polls", () => ({ useEntryPollExtractor: () => undefined }));

import EditPage from "@/app/publish/entry/[author]/[permlink]/_page";
import { PublishStateProvider, usePublishState } from "@/app/publish/_hooks/use-publish-state";

function NewPost() {
  const { title, content, tags } = usePublishState();
  return <output>{JSON.stringify({ title, content, tags })}</output>;
}

describe("another author's post on the edit page", () => {
  it("stays behind when the reader goes on to a new post", () => {
    const client = new QueryClient();
    const page = (child: React.ReactNode) => (
      <QueryClientProvider client={client}>
        <PublishStateProvider>{child}</PublishStateProvider>
      </QueryClientProvider>
    );
    const view = render(page(<EditPage />));
    fireEvent.click(screen.getByText("publish.back-to-editor"));
    view.rerender(page(<NewPost />));
    expect(JSON.parse(screen.getByRole("status").textContent!)).toEqual({ title: "", content: "", tags: [] });
  });
});
