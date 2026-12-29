import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { useContext, type PropsWithChildren } from "react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  comment: vi.fn(async (..._args: any[]) => undefined),
  addSchedule: vi.fn(async (..._args: any[]) => undefined)
}));
const account = vi.hoisted(() => ({
  username: "alice",
  activeUser: { username: "alice" },
  account: { name: "alice" },
  isLoading: false
}));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token")
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: async () => undefined }) },
  validatePostCreating: vi.fn(async () => undefined),
  getPostHeaderQueryOptions: () => ({
    queryKey: ["header"],
    queryFn: async () => {
      throw new Error("Assert Exception:Post alice/a-post does not exist");
    }
  }),
  getAccountFullQueryOptions: (name: string) => ({
    queryKey: ["account", name],
    queryFn: async () => ({ name, posting: { account_auths: [["ecency.app", 1]] } })
  }),
  addSchedule: h.addSchedule
}));
vi.mock("@/api/sdk-mutations", () => ({
  useCommentMutation: () => ({ mutateAsync: h.comment }),
  useReblogMutation: () => ({ mutateAsync: vi.fn() })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("@/core/hooks", () => ({ useActiveAccount: () => account }));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => account }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));

import { usePublishApi } from "@/app/submit/_api/publish";
import { useScheduleApi } from "@/app/submit/_api/schedule";
import { PollsContext, PollsManager } from "@/app/submit/_hooks/polls-manager";
import { usePollsCreationManagement } from "@/features/polls";

const endTime = new Date(2030, 4, 6, 10, 30);

describe.each(["published", "scheduled"])("a post with a poll that is %s", (how) => {
  it("takes its poll along, and leaves none for the next post", async () => {
    localStorage.setItem(
      "ecency_sa_pll",
      JSON.stringify({
        title: "Tea?",
        choices: ["yes", "no"],
        filters: { accountAge: 30 },
        endTime,
        interpretation: "number_of_votes"
      })
    );
    const { result } = renderHook(
      () => {
        const { activePoll } = useContext(PollsContext);
        return {
          published: usePublishApi(vi.fn()),
          scheduled: useScheduleApi(vi.fn()),
          form: usePollsCreationManagement(activePoll),
          activePoll
        } as any;
      },
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={new QueryClient()}>
            <PollsManager persist={true}>{children}</PollsManager>
          </QueryClientProvider>
        )
      }
    );
    expect(result.current.form.title).toBe("Tea?");

    await act(async () => {
      await result.current[how].mutateAsync({
        title: "A post",
        tags: ["tea"],
        body: "Which one?",
        description: "",
        reward: "default",
        reblogSwitch: false,
        beneficiaries: [],
        schedule: "2027-09-20T10:00:00.000Z"
      });
    });

    const metadata =
      how === "published"
        ? h.comment.mock.calls[0][0].jsonMetadata
        : h.addSchedule.mock.calls[0][4];
    expect(metadata).toMatchObject({ question: "Tea?", end_time: endTime.getTime() / 1000 });
    expect(result.current.activePoll).toBeUndefined();
    expect(result.current.form.title).toBe("");
    expect(Object.keys(localStorage).filter((key) => key.includes("pll"))).toEqual([]);
  });
});
