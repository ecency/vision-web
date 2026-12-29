import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  addSchedule: vi.fn(async (): Promise<unknown> => []),
  deleteSchedule: vi.fn(async (): Promise<unknown> => []),
  moveSchedule: vi.fn(async (): Promise<unknown> => []),
}));
vi.mock("@/modules/private-api/requests", () => h);
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options,
}));

import { ConfigManager } from "@/modules/core/config";
import { QueryKeys } from "@/modules/core/query-keys";
import { useAddSchedule } from "./use-add-schedule";
import { useDeleteSchedule } from "./use-delete-schedule";
import { useMoveSchedule } from "./use-move-schedule";

const PAGES = QueryKeys.posts.schedulesInfinite("alice", 10);
const LIST = QueryKeys.posts.schedules("alice");
const DRAFT_PAGES = QueryKeys.posts.draftsInfinite("alice", 10);

let qc: QueryClient;
const isOld = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;
/** Runs the hook's request and what follows its answer. */
async function run(useHook: typeof useMoveSchedule | typeof useDeleteSchedule) {
  const { mutationFn, onSuccess } = useHook("alice", "token") as unknown as {
    mutationFn: (variables: { id: string }) => Promise<unknown>;
    onSuccess: (data: unknown) => void;
  };
  onSuccess(await mutationFn({ id: "one" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  qc = new QueryClient();
  ConfigManager.setQueryClient(qc);
  for (const key of [PAGES, DRAFT_PAGES]) {
    qc.setQueryData(key, { pages: [{ data: [{ _id: "one" }] }], pageParams: [0] });
  }
  qc.setQueryData(LIST, [{ _id: "one" }]);
});

// The dialog "Scheduled posts" reads the pages, not the plain list.
describe.each([
  ["deleted", useDeleteSchedule],
  ["moved to the drafts", useMoveSchedule],
])("a scheduled post that was %s", (_name, useHook) => {
  it.each([
    ["the list", []],
    ["nothing", ""],
  ])("makes the pages of the list old when the server answers with %s", async (_answer, data) => {
    h.deleteSchedule.mockResolvedValue(data);
    h.moveSchedule.mockResolvedValue(data);

    await run(useHook);

    expect(isOld(PAGES)).toBe(true);
  });
});

it("a scheduled post that was moved makes the pages of the drafts old", async () => {
  await run(useMoveSchedule);

  expect(isOld(DRAFT_PAGES)).toBe(true);
});

it("a new scheduled post makes the pages of the list old", async () => {
  const { mutationFn, onSuccess } = useAddSchedule("alice", "token") as unknown as {
    mutationFn: (variables: object) => Promise<unknown>;
    onSuccess: () => void;
  };
  await mutationFn({ permlink: "two" });
  onSuccess();

  expect(isOld(PAGES)).toBe(true);
});
