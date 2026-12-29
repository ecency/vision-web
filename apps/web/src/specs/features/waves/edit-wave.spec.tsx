import { act, renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import React, { type PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentPayload } from "@ecency/sdk";
import type { Entry, WaveEntry } from "@/entities";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { createTestQueryClient, mockEntry, mockFullAccount } from "@/specs/test-utils";

const mocks = vi.hoisted(() => ({
  sdkComment: vi.fn(async (_: unknown) => ({ id: "tx" })),
  getPost: vi.fn(),
  stage: vi.fn(),
  openInNewTab: vi.fn(),
  success: vi.fn(),
  error: vi.fn()
}));

vi.mock("@/api/sdk-mutations", () => ({
  useCommentMutation: () => ({ mutateAsync: mocks.sdkComment })
}));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => mocks.stage }));
vi.mock("@/utils/open-in-new-tab", () => ({ openInNewTab: mocks.openInNewTab }));
vi.mock("@/features/shared", () => ({
  success: mocks.success,
  error: mocks.error,
  info: vi.fn()
}));
vi.mock("@/core/dmca-posts", async () => ({
  ...(await vi.importActual<object>("@/core/dmca-posts")),
  isTakenDownPost: vi.fn(() => false)
}));
vi.mock("@/api/threespeak-embed/link-after-broadcast", () => ({ linkThreeSpeakEmbed: vi.fn() }));
vi.mock("@/api/rc-shortfall-report", () => ({ reportRcRejection: vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "t")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPost: mocks.getPost,
  validatePostCreating: vi.fn(async () => true),
  getAccountPostsQueryOptions: vi.fn((host: string) => ({
    queryKey: ["posts", host],
    queryFn: async () => [{ author: host, permlink: "todays-container" }]
  }))
}));

import { useWaveSubmit } from "@/features/waves/hooks/use-wave-submit";
import { useWavesApi } from "@/features/waves/components/wave-form/api/use-waves-api";
import { useThreadsApi } from "@/app/decks/_components/deck-threads-form/api/threads-api";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { isTakenDownPost } from "@/core/dmca-posts";
import { PollsContext } from "@/features/polls/hooks/polls-manager";

const VIDEO = "https://play.3speak.tv/embed?v=alice/abc";
const poll = {
  title: "Tea?",
  choices: ["yes", "no"],
  voteChange: true,
  hideVotes: false,
  maxChoicesVoted: 1,
  filters: { accountAge: 0 },
  endTime: new Date(1_900_000_000_000),
  interpretation: "number_of_votes"
};

/** The wave as the chain has it. */
const published = (over: object = {}) =>
  mockEntry({
    author: "alice",
    permlink: "wave-1",
    parent_author: "peak.snaps",
    parent_permlink: "snap-container-7",
    body: "yesterday wave",
    json_metadata: { app: "peakd/1", tags: ["snaps"], format: "markdown" } as any,
    ...over
  });

/** The same wave as a row of the feed: no parent. */
const row = (over: object = {}) => {
  const { parent_author, parent_permlink, depth, ...entry } = published(over) as WaveEntry;
  return { ...entry, host: "peak.snaps" } as WaveEntry;
};

let activePoll: unknown;
let queryClient = createTestQueryClient();
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={queryClient}>
    <PollsContext.Provider value={{ activePoll } as any}>{children}</PollsContext.Provider>
  </QueryClientProvider>
);

const onSuccess = vi.fn();
/** Sends the form of the waves page. */
async function submit(entry: WaveEntry | undefined, text: string, over: object = {}) {
  const { result } = renderHook(() => useWaveSubmit(entry, undefined, onSuccess), { wrapper });
  let item: WaveEntry | undefined;
  await act(async () => {
    item = await result.current
      .mutateAsync({
        text,
        image: "",
        imageName: "",
        video: "",
        videoThumbnail: "",
        host: "ecency.waves",
        ...over
      })
      .catch(() => undefined);
  });
  return item;
}
const sent = () => mocks.sdkComment.mock.calls.map(([payload]) => payload as CommentPayload);

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = createTestQueryClient();
  activePoll = undefined;
  // What a node says about a post it does not have (yet).
  mocks.getPost.mockImplementation(async (author, permlink) => {
    throw new Error(`Assert Exception:Post ${author}/${permlink} does not exist`);
  });
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    account: mockFullAccount({ name: "alice" }),
    isLoading: false
  } as any);
});

describe("editing a wave", () => {
  // Dbuzz publishes them like that, in its community.
  it("edits a root post without a title", async () => {
    const root = {
      parent_author: undefined,
      parent_permlink: undefined,
      depth: 0,
      category: "hive-193084",
      title: ""
    };
    mocks.getPost.mockResolvedValue(published(root));
    await submit(published(root) as WaveEntry, "yesterday wave, fixed", { host: "dbuzz" });

    expect(sent()).toEqual([
      expect.objectContaining({
        permlink: "wave-1",
        parentAuthor: "",
        parentPermlink: "hive-193084",
        isUpdate: true
      })
    ]);
  });

  // This form knows no title: the edit would take it away.
  it("leaves a root post with a title alone", async () => {
    const root = {
      parent_author: undefined,
      parent_permlink: undefined,
      depth: 0,
      category: "hive-125125",
      title: "A long read"
    };
    mocks.getPost.mockResolvedValue(published(root));
    await submit(published(root) as WaveEntry, "fixed");
    expect(sent()).toEqual([]);
    expect(mocks.error).toHaveBeenCalled();
  });

  it("names the parent the wave has on the chain, which a row of the feed does not know", async () => {
    mocks.getPost.mockResolvedValue(published());
    const item = await submit(row({ updated: "2999-01-01T00:00:00" }), "yesterday wave, fixed");

    expect(mocks.getPost).toHaveBeenCalledWith("alice", "wave-1");
    expect(sent()).toEqual([
      expect.objectContaining({
        permlink: "wave-1",
        parentAuthor: "peak.snaps",
        parentPermlink: "snap-container-7",
        isUpdate: true
      })
    ]);
    expect(sent()[0]).not.toHaveProperty("options");
    expect(item).toMatchObject({
      body: "yesterday wave, fixed",
      host: "peak.snaps",
      parent_author: "peak.snaps",
      parent_permlink: "snap-container-7"
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("sends nothing while the parent is not known", async () => {
    await submit(row(), "yesterday wave, fixed");
    for (const failure of [
      "Request timeout",
      "Assert Exception:Post alice/wave-1 was deleted 3 times"
    ]) {
      mocks.getPost.mockRejectedValue(new Error(failure));
      await submit({ ...row(), ...published() } as WaveEntry, "yesterday wave, fixed");
    }
    expect(sent()).toEqual([]);
    expect(mocks.error).toHaveBeenCalledTimes(3);
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("is never turned into a new post, and may be as long as a reply", async () => {
    mocks.getPost.mockResolvedValue(published());
    await submit(row(), "a".repeat(750));
    expect(sent()).toHaveLength(1);
    await submit(row(), "a".repeat(751));
    expect(sent()).toHaveLength(1);
    expect(mocks.error).toHaveBeenCalledWith("decks.threads-form.max-length");
    expect(mocks.openInNewTab).not.toHaveBeenCalled();

    await submit(undefined, "a".repeat(251));
    expect(mocks.openInNewTab).toHaveBeenCalledWith("/publish");
  });

  it("reports a success only when something was saved", async () => {
    const wave = row();
    await submit(wave, "yesterday wave");
    // The dialog closes all the same.
    expect(onSuccess).toHaveBeenCalledWith(wave);

    vi.mocked(useActiveAccount).mockReturnValue({
      username: "alice",
      account: undefined,
      isLoading: false
    } as any);
    await submit(wave, "changed");
    expect(sent()).toEqual([]);
    expect(mocks.error).toHaveBeenCalledWith("g.server-error");
    expect(mocks.success).not.toHaveBeenCalled();
  });
});

const entryKeyOf = (permlink: string) =>
  EcencyEntriesCacheManagement.getEntryQueryByPath("alice", permlink).queryKey;
const container = mockEntry({ author: "ecency.waves", permlink: "todays-container" });
const useSenders: Record<string, () => (raw: string, wave?: WaveEntry) => Promise<Entry>> = {
  "the waves page": function useWavesSender() {
    const { mutateAsync } = useWavesApi();
    return (raw, editingEntry) =>
      mutateAsync({ entry: container, raw, editingEntry, host: "ecency.waves" }) as Promise<Entry>;
  },
  "the decks": function useDecksSender() {
    const { request } = useThreadsApi();
    return (raw, editingEntry) => request(container, raw, editingEntry as any, activePoll as any);
  }
};

describe.each(Object.entries(useSenders))("the metadata of a wave edited in %s", (_, useSender) => {
  const send = async (raw: string, wave?: WaveEntry) => {
    const { result } = renderHook(useSender, { wrapper });
    let entry!: Entry;
    await act(async () => void (entry = await result.current(raw, wave)));
    return entry;
  };
  const meta = () => sent().at(-1)!.jsonMetadata as Record<string, unknown>;
  const edit = async (over: object, raw: string) => {
    mocks.getPost.mockResolvedValue(published(over));
    await send(raw, row(over));
    expect(sent().at(-1)).toMatchObject({
      parentAuthor: "peak.snaps",
      parentPermlink: "snap-container-7",
      isUpdate: true
    });
    return meta();
  };

  it("is sent only by its author, also when the account was switched meanwhile", async () => {
    mocks.getPost.mockResolvedValue(published());
    vi.mocked(useActiveAccount).mockReturnValue({
      username: "bob",
      account: mockFullAccount({ name: "bob" }),
      isLoading: false
    } as any);
    await expect(send("alice's words", row())).rejects.toThrow("publish.edit-other-author");
    expect(sent()).toEqual([]);
  });

  it("is left alone when its text was taken down, or when a node answers about another post", async () => {
    vi.mocked(isTakenDownPost).mockReturnValueOnce(true);
    mocks.getPost.mockResolvedValue(published({ json_metadata: {} }));
    await expect(send("new", row())).rejects.toThrow("g.server-error");
    mocks.getPost.mockResolvedValue(published({ permlink: "another" }));
    await expect(send("new", row())).rejects.toThrow("g.server-error");
    expect(sent()).toEqual([]);
  });

  it("does not keep the picture of a video that another video replaced", async () => {
    const thumb = "https://images.hive.blog/old-video.jpg";
    const json_metadata = {
      app: "x",
      format: "markdown",
      tags: ["snaps"],
      image: [thumb],
      thumbnails: [thumb]
    };
    const kept = await edit({ body: `look\n${VIDEO}`, json_metadata }, `look!\n${VIDEO}`);
    expect(kept).toMatchObject({ image: [thumb], thumbnails: [thumb] });
    const other = await edit({ body: `look\n${VIDEO}`, json_metadata }, `look\n${VIDEO}-2`);
    expect(JSON.stringify(other)).not.toContain(thumb);
  });

  it("shows the new text everywhere at once", async () => {
    queryClient.setQueryData(entryKeyOf("wave-1"), row());
    mocks.getPost.mockResolvedValue(published());
    const saved = await send("new #tea", row());
    expect(saved).toMatchObject({ body: "new #tea", json_metadata: { tags: ["snaps", "tea"] } });
    expect(queryClient.getQueryData(entryKeyOf("wave-1"))).toMatchObject({
      body: "new #tea",
      host: "peak.snaps",
      parent_permlink: "snap-container-7"
    });
  });

  it("keeps what others did to it while the edit was on its way", async () => {
    queryClient.setQueryData(entryKeyOf("wave-1"), row({ children: 2 }));
    mocks.getPost.mockResolvedValue(published());
    mocks.sdkComment.mockImplementationOnce(async () => {
      queryClient.setQueryData(entryKeyOf("wave-1"), row({ children: 5 }));
      return { id: "tx" };
    });
    expect(await send("new", row({ children: 2 }))).toMatchObject({ body: "new", children: 5 });
    expect(queryClient.getQueryData(entryKeyOf("wave-1"))).toMatchObject({
      body: "new",
      children: 5
    });
  });

  it("goes on from the edit before, when the node does not have that one yet", async () => {
    const [a, b] = ["https://images.hive.blog/a.jpg", "https://images.hive.blog/b.jpg"];
    const updated = "2026-12-28T10:00:00";
    const old = { body: `x\n${VIDEO}`, json_metadata: { thumbnails: [a] }, updated };
    mocks.getPost.mockResolvedValue(published(old));
    const first = (await send(`x\n${VIDEO}-2`, row(old))) as WaveEntry;
    first.json_metadata = { ...first.json_metadata, thumbnails: [b] } as never;
    await send(`y\n${VIDEO}-2`, first);
    expect(meta()).toMatchObject({ thumbnails: [b] });

    // Edited somewhere else since.
    mocks.getPost.mockResolvedValue(
      published({ body: "z", json_metadata: { tags: ["later"] }, updated: "2999-01-01T00:00:00" })
    );
    await send("z!", first);
    expect(meta()).toMatchObject({ tags: ["later"] });
  });

  it("does not publish the title a node makes up for a wave, which has none", async () => {
    await edit({ title: "RE: Waves of today" }, "new text");
    expect(sent().at(-1)!.title).toBe("");
  });

  it("keeps what the form does not know", async () => {
    const decentmemes = { v: 1, templateIds: ["tpl-1"] };
    expect(
      await edit(
        {
          body: "old #Coffee",
          json_metadata: {
            app: "peakd/1",
            format: "markdown",
            tags: ["snaps", "coffee"],
            decentmemes
          }
        },
        "new #tea"
      )
    ).toEqual({ app: "peakd/1", format: "markdown", tags: ["snaps", "tea"], decentmemes });
  });

  it("keeps the poll of a wave that was sent a moment ago", async () => {
    activePoll = poll;
    const wave = (await send("Tea or cofee?")) as WaveEntry;
    const first = meta();
    expect(first).toMatchObject({ content_type: "poll", question: "Tea?" });
    // The page shows the poll at once.
    expect(wave.json_metadata).toMatchObject({ content_type: "poll", question: "Tea?" });

    activePoll = undefined;
    await send("Tea or coffee?", wave);
    expect(meta()).toEqual(first);
    expect(sent()[1]).toMatchObject({
      permlink: wave.permlink,
      parentPermlink: "todays-container"
    });
  });

  it("follows the pictures of the text", async () => {
    const [a, b] = ["https://images.ecency.com/a.png", "https://images.ecency.com/b.png"];
    const before = {
      body: `x<br>![](${a})`,
      json_metadata: { image: [a], thumbnails: [a], tags: ["x"] }
    };
    expect(await edit(before, `y<br>![](${a})`)).toMatchObject({ image: [a], thumbnails: [a] });
    expect(await edit(before, `x<br>![](${b})`)).toMatchObject({ image: [b], thumbnails: [b] });
    const none = await edit(before, "x");
    expect([none.image, none.thumbnails]).toEqual([undefined, undefined]);
  });

  it("follows them also when an address is written as in HTML", async () => {
    const address = "https://images.ecency.com/p/abc?mode=fit&width=9&height=9";
    const text = `<img src="${address.replace(/&/g, "&amp;")}">`;
    const before = { body: `x<br>${text}`, json_metadata: { image: [address] } };
    expect((await edit(before, `y<br>${text}`)).image).toEqual([address]);
    expect((await edit(before, "x")).image).toBeUndefined();
  });

  it("keeps the picture of a video as long as the video is there", async () => {
    const image = ["https://images.ecency.com/of-the-video.jpg"];
    const before = { body: `x<br>${VIDEO}`, json_metadata: { image, thumbnails: image } };
    expect(await edit(before, `y<br>${VIDEO}`)).toMatchObject({ image, thumbnails: image });
    expect((await edit(before, "y")).image).toBeUndefined();
  });

  it("is a whole one when the published one cannot be read", async () => {
    expect(await edit({ json_metadata: "{broken" }, "fixed")).toEqual({
      app: expect.stringContaining("ecency/"),
      format: "markdown+html",
      tags: ["ecency"]
    });
  });
});
