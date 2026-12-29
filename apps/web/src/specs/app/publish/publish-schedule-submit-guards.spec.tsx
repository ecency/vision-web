import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  commentMutation: vi.fn(async (..._args: unknown[]) => undefined),
  reblogMutation: vi.fn(async (..._args: unknown[]) => undefined),
  addSchedule: vi.fn(async (..._args: unknown[]) => undefined),
  addDraft: vi.fn(async (..._args: unknown[]) => ({ drafts: [] })),
  updateDraft: vi.fn(async (..._args: unknown[]) => ({ drafts: [] })),
  postHeader: vi.fn(async (_author: string, _permlink: string): Promise<unknown> => null),
  accountOnChain: vi.fn(async (): Promise<unknown> => null),
  askForPostingPermission: vi.fn(async (_username: string) => true),
  toasts: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  queryClient: { current: null as unknown },
  /** The account as it was read before. */
  cachedAccount: undefined as unknown,
  state: {} as Record<string, unknown>
}));

const account = vi.hoisted(() => ({
  username: "author",
  activeUser: { username: "author" },
  account: { name: "author" },
  isLoading: false
}));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token")
}));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    validatePostCreating: vi.fn(async () => undefined),
    EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: vi.fn(async () => undefined) }) },
    getPostHeaderQueryOptions: (author: string, permlink: string) => ({
      queryKey: actual.QueryKeys.posts.postHeader(author, permlink),
      queryFn: () => h.postHeader(author, permlink),
      initialData: null
    }),
    getAccountFullQueryOptions: (username: string) => ({
      queryKey: actual.QueryKeys.accounts.full(username),
      queryFn: () => h.accountOnChain()
    }),
    addSchedule: h.addSchedule,
    addDraft: h.addDraft,
    updateDraft: h.updateDraft
  };
});
vi.mock("@/providers/sdk/web-broadcast-adapter", () => ({
  askForPostingPermission: h.askForPostingPermission
}));
vi.mock("@/api/sdk-mutations", () => ({
  useCommentMutation: () => ({ mutateAsync: h.commentMutation }),
  useReblogMutation: () => ({ mutateAsync: h.reblogMutation })
}));
vi.mock("@/api/mutations/validate-post-updating", () => ({
  useValidatePostUpdating: () => ({ mutateAsync: vi.fn(async () => undefined) })
}));
vi.mock("@/app/submit/_hooks/polls-manager", async () => {
  const { createContext } = await import("react");
  return { PollsContext: createContext({ activePoll: undefined, clearActivePoll: () => {} }) };
});
vi.mock("@/features/polls", () => ({
  usePollsCreationManagement: () => ({ clearAll: vi.fn() })
}));
vi.mock("@/features/shared", () => h.toasts);
vi.mock("@/core/sentry/lazy-sentry", () => ({
  sentry: { captureException: vi.fn(), captureMessage: vi.fn() }
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { useUpdateEntry: () => ({ updateEntryQueryData: vi.fn() }) }
}));
vi.mock("@/core/hooks", () => ({ useActiveAccount: () => account }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => account }));
vi.mock("@/core/react-query", () => ({ getQueryClient: () => h.queryClient.current }));
vi.mock("@/utils/refresh-quests", () => ({ scheduleQuestsRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));
vi.mock("@/app/publish/_hooks", () => ({ usePublishState: () => h.state }));

import { usePublishApi } from "@/app/publish/_api/use-publish";
import { useScheduleApi } from "@/app/publish/_api/use-schedule";
import { useSaveDraftApi } from "@/app/publish/_api/use-save-draft";
import { useSaveTemplateApi } from "@/app/publish/_api/use-save-template";
import { usePostEdit } from "@/app/publish/entry/[author]/[permlink]/_hooks/use-post-edit";
import { usePublishApi as useClassicPublishApi } from "@/app/submit/_api/publish";
import { useScheduleApi as useClassicScheduleApi } from "@/app/submit/_api/schedule";
import { QueryKeys } from "@ecency/sdk";
import { findPermlinkForLater } from "@/app/publish/_utils/find-free-permlink";
import { buildPublishOperation } from "@/app/publish/_utils/build-publish-operation";
import type { Entry } from "@/entities";

const TITLE = "Hello community";
const BODY = "Some words for the community.";
const TAGS = ["hive-123456", "travel"];
const WHEN = new Date("2027-01-10T10:00:00.000Z");

function mount<R>(useHook: () => R) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.queryClient.current = queryClient;
  queryClient.setQueryData(QueryKeys.accounts.full("author"), h.cachedAccount);
  return renderHook(useHook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }).result;
}

async function outcome(run: () => Promise<unknown>) {
  let thrown: unknown;
  let value: unknown;
  await act(async () => {
    try {
      value = await run();
    } catch (e) {
      thrown = e;
    }
  });
  return { thrown, value };
}

const classicPost = {
  title: TITLE,
  tags: TAGS,
  body: BODY,
  description: "",
  reward: "default" as const,
  reblogSwitch: true,
  beneficiaries: []
};

const publish = () => {
  const result = mount(() => usePublishApi());
  return outcome(() => result.current.mutateAsync());
};
const schedule = (_body?: string) => {
  const result = mount(() => useScheduleApi());
  return outcome(() => result.current.mutateAsync(WHEN));
};
const classicPublish = () => {
  const result = mount(() => useClassicPublishApi(vi.fn()));
  return outcome(() => result.current.mutateAsync(classicPost));
};
const classicSchedule = (body = BODY) => {
  const result = mount(() => useClassicScheduleApi(vi.fn()));
  return outcome(() =>
    result.current.mutateAsync({ ...classicPost, body, schedule: WHEN.toISOString() })
  );
};

const sentPermlink = {
  comment: () => (h.commentMutation.mock.calls[0]?.[0] as { permlink: string })?.permlink,
  schedule: () => h.addSchedule.mock.calls[0]?.[1] as string
};

const PLAIN = /^hello-community$/;
const WITH_ENDING = /^hello-community-.+/;
const PATHS = [
  ["publish", publish, sentPermlink.comment, PLAIN],
  ["schedule", schedule, sentPermlink.schedule, WITH_ENDING],
  ["classic publish", classicPublish, sentPermlink.comment, PLAIN],
  ["classic schedule", classicSchedule, sentPermlink.schedule, WITH_ENDING]
] as const;
const SCHEDULES = [
  ["schedule", schedule],
  ["classic schedule", classicSchedule]
] as const;
const mayPost = (...names: string[]) => ({
  name: "author",
  posting: { weight_threshold: 1, account_auths: names.map((name) => [name, 1]), key_auths: [] }
});

beforeEach(() => {
  vi.clearAllMocks();
  h.postHeader.mockImplementation(async (author, permlink) => {
    throw new Error(`Assert Exception:Post ${author}/${permlink} does not exist`);
  });
  h.reblogMutation.mockResolvedValue(undefined);
  h.addSchedule.mockResolvedValue(undefined);
  h.accountOnChain.mockResolvedValue(mayPost("ecency.app"));
  h.askForPostingPermission.mockResolvedValue(true);
  h.cachedAccount = undefined;
  h.state = {
    title: TITLE,
    content: BODY,
    tags: TAGS,
    metaDescription: "",
    selectedThumbnail: undefined,
    reward: "default",
    beneficiaries: [],
    isReblogToCommunity: true,
    poll: undefined,
    postLinks: [],
    location: undefined,
    decentMemes: undefined,
    aiTools: undefined
  };
});

describe.each(PATHS)("%s: the post address", (_name, send, sent, free) => {
  it("sends nothing when the check itself failed", async () => {
    h.postHeader.mockRejectedValue(new Error("Request timed out"));

    const { thrown } = await send();

    expect(sent()).toBeUndefined();
    expect((thrown as Error)?.message).toBe("submit.permlink-check-failed");
  });

  // One that waits is not on the chain yet, so a later post would get the same plain address.
  it("is the plain one only for a post that goes out at once", async () => {
    await send();

    expect(sent()).toMatch(free);
  });

  it.each([
    ["exists", async () => ({ author: "author" })],
    [
      "was deleted",
      async () => {
        throw Object.assign(new Error("Invalid parameters"), {
          data: "Post author/hello-community was deleted 1 time(s)"
        });
      }
    ]
  ])("takes another address when a post at it %s", async (_case, answer) => {
    h.postHeader.mockImplementationOnce(answer);

    await send();

    expect(sent()).toMatch(/^hello-community-.+/);
  });
});

describe.each([
  ["publish", publish],
  ["classic publish", classicPublish]
] as const)("%s: a failed reblog after the post went out", (_name, send) => {
  it("counts as published and tells the author about the reblog", async () => {
    h.reblogMutation.mockRejectedValue(new Error("node is down"));

    const { thrown, value } = await send();

    expect(thrown).toBeUndefined();
    expect((value as [Entry])[0].permlink).toBe("hello-community");
    expect(h.toasts.error).toHaveBeenCalledTimes(1);
    expect(h.toasts.error.mock.calls[0][0]).toBe("submit.reblog-failed");
  });
});

describe.each(SCHEDULES)("%s: what the author is told", (_name, send) => {
  it("shows the reason of the server once", async () => {
    h.addSchedule.mockRejectedValue(
      Object.assign(new Error("Request failed with status 406"), {
        status: 406,
        data: { message: "Schedule date is in the past" }
      })
    );

    const { thrown } = await send();

    // Both editors show what is thrown.
    expect((thrown as Error).message).toBe("Schedule date is in the past");
    expect(h.toasts.error).not.toHaveBeenCalled();
  });
});

// The server may have kept a post whose answer got lost. It knows it by its address.
describe.each(SCHEDULES)("%s: another try after an answer that got lost", (_name, send) => {
  const addresses = () => h.addSchedule.mock.calls.map((call) => call[1]);
  const loseTheAnswer = async () => {
    // A try that went through leaves nothing behind.
    await send();
    h.addSchedule.mockClear();
    h.addSchedule.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await send();
  };

  it("sends the same address again, and a new one for the next post", async () => {
    await loseTheAnswer();
    await send();
    await send();

    const [lost, again, next] = addresses();
    expect(lost).toMatch(WITH_ENDING);
    expect(again).toBe(lost);
    expect(next).not.toBe(lost);
  });

  it("gives another post of the same title an address of its own", async () => {
    await loseTheAnswer();
    h.state = { ...h.state, content: "Other words." };
    await send("Other words.");

    const [lost, other] = addresses();
    expect(other).toMatch(WITH_ENDING);
    expect(other).not.toBe(lost);
  });

  it("sends the address of each text again when the author goes back to it", async () => {
    const loseWith = async (text: string) => {
      h.addSchedule.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      h.state = { ...h.state, content: text };
      await send(text);
    };
    await loseTheAnswer();
    await loseWith("Other words.");
    await loseWith(BODY);
    // One that went through leaves the address of the other text.
    h.state = { ...h.state, content: "Other words." };
    await send("Other words.");
    await loseWith(BODY);

    const [first, other, ...later] = addresses();
    expect(other).not.toBe(first);
    expect(later).toEqual([first, other, first]);
  });

  it("tells that the post is there already", async () => {
    await loseTheAnswer();
    h.addSchedule.mockRejectedValueOnce(
      Object.assign(new Error("Request failed with status 409"), {
        status: 409,
        data: { message: "username-permlink is already exists" }
      })
    );
    const { thrown } = await send();

    expect((thrown as Error).message).toBe("submit.already-scheduled");
  });

  it("sends nothing when the post is out by now", async () => {
    await loseTheAnswer();
    const [lost] = addresses();
    h.postHeader.mockImplementation(async (author, permlink) => {
      if (permlink === lost) return { author };
      throw new Error(`Assert Exception:Post ${author}/${permlink} does not exist`);
    });
    const { thrown } = await send();

    expect((thrown as Error).message).toBe("submit.already-scheduled");
    expect(addresses()).toEqual([lost]);
  });
});

it("a post that is scheduled twice at once has one address", async () => {
  const find = () => findPermlinkForLater(new QueryClient(), "author", "Pressed twice", BODY);
  const [one, two] = await Promise.all([find(), find()]);

  expect(two).toBe(one);
});

it("a post keeps its address when the browser stores nothing", async () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage is full", "QuotaExceededError");
  });
  const find = () => findPermlinkForLater(new QueryClient(), "author", "Not stored", BODY);

  const permlink = await find();

  expect(await find()).toBe(permlink);
  setItem.mockRestore();
});

it("a post keeps its address when the page is loaded again after a lost answer", async () => {
  const permlink = await findPermlinkForLater(new QueryClient(), "author", "Loaded again", BODY);

  vi.resetModules();
  const afterReload = await import("@/app/publish/_utils/find-free-permlink");

  expect(
    await afterReload.findPermlinkForLater(new QueryClient(), "author", "Loaded again", BODY)
  ).toBe(permlink);
});

// Ecency sends a scheduled post itself, which the chain takes only with the author's permission.
describe.each(SCHEDULES)("%s: the permission to post", (_name, send) => {
  it("is not asked for when it is there", async () => {
    await send();

    expect(h.askForPostingPermission).not.toHaveBeenCalled();
    expect(h.addSchedule).toHaveBeenCalledTimes(1);
  });

  it("is asked for when it is missing, and the post is scheduled then", async () => {
    h.accountOnChain.mockResolvedValue(mayPost("peakd.app"));

    await send();

    expect(h.toasts.info).toHaveBeenCalledWith("submit.schedule-needs-permission");
    expect(h.askForPostingPermission).toHaveBeenCalledWith("author");
    expect(h.addSchedule).toHaveBeenCalledTimes(1);
  });

  it("is asked for when it weighs less than the account asks for", async () => {
    const account = mayPost("ecency.app");
    account.posting.weight_threshold = 2;
    h.accountOnChain.mockResolvedValue(account);

    await send();

    expect(h.askForPostingPermission).toHaveBeenCalledWith("author");
  });

  it("counts as it is now, not as it was read before", async () => {
    h.cachedAccount = mayPost("ecency.app");
    h.accountOnChain.mockResolvedValue(mayPost());

    await send();

    expect(h.askForPostingPermission).toHaveBeenCalledWith("author");
  });

  it("schedules nothing when the author declines", async () => {
    h.accountOnChain.mockResolvedValue(mayPost());
    h.askForPostingPermission.mockResolvedValue(false);

    const { thrown } = await send();

    expect((thrown as Error).message).toBe("submit.schedule-needs-permission");
    expect(h.addSchedule).not.toHaveBeenCalled();
  });

  it("schedules nothing when it could not be read", async () => {
    h.accountOnChain.mockRejectedValue(new Error("Request timed out"));

    const { thrown } = await send();

    expect(thrown).toBeInstanceOf(Error);
    expect(h.askForPostingPermission).not.toHaveBeenCalled();
    expect(h.addSchedule).not.toHaveBeenCalled();
  });
});

describe("a scheduled post", () => {
  it("carries the same body, metadata and beneficiaries as a published one", async () => {
    const image = "https://images.ecency.com/DQmMeme/meme.png";
    h.state = {
      ...h.state,
      content: `Look ![](${image})\n\nhttps://play.3speak.tv/embed?v=author/abcd1234`,
      beneficiaries: [{ account: "friend", weight: 500 }],
      decentMemes: [
        {
          url: image,
          imageUrl: image,
          templateId: "t1",
          templateIds: ["t1"],
          beneficiaries: [{ account: "memer", weight: 300 }]
        }
      ]
    };

    await schedule();

    const expected = await buildPublishOperation({
      author: "author",
      permlink: sentPermlink.schedule(),
      ...(h.state as unknown as { title: string; content: string; tags: string[] })
    });
    const [, , , body, meta, options] = h.addSchedule.mock.calls[0] as any[];
    expect(body).toBe(expected.op.body);
    expect(meta).toEqual(expected.jsonMetadata);
    expect(options).toEqual(expected.options);
    // The 3Speak share is part of what publishing enforces.
    expect(options.extensions[0][1].beneficiaries.length).toBeGreaterThan(1);
  });
});

describe("a body with an image that was not uploaded", () => {
  const BLOB_BODY = "Text ![](blob:https://ecency.com/0f5e2c1a-7b7e-4f4e-9d3b-0a8d5a1e2b3c) more";
  const ENTRY = {
    author: "author",
    permlink: "p",
    category: "travel",
    title: TITLE,
    body: BODY,
    json_metadata: { tags: TAGS }
  } as unknown as Entry;

  it.each([
    ["published", publish],
    ["scheduled", schedule],
    [
      "saved as a draft",
      () => {
        const result = mount(() => useSaveDraftApi());
        return outcome(() => result.current.mutateAsync({ redirect: false }));
      }
    ],
    [
      "saved as a template",
      () => {
        const result = mount(() => useSaveTemplateApi());
        return outcome(() => result.current.mutateAsync({ name: "t" }));
      }
    ],
    [
      "sent as an edit",
      () => {
        const result = mount(() => usePostEdit(ENTRY));
        return outcome(() =>
          result.current.mutateAsync({ title: TITLE, tags: TAGS, body: BLOB_BODY })
        );
      }
    ]
  ])("is not %s", async (_name, send) => {
    h.state = { ...h.state, content: BLOB_BODY };

    const { thrown } = await send();

    for (const sent of [h.commentMutation, h.addSchedule, h.addDraft, h.updateDraft]) {
      expect(sent).not.toHaveBeenCalled();
    }
    expect((thrown as Error)?.message).toBe("publish.image-not-uploaded");
  });
});
