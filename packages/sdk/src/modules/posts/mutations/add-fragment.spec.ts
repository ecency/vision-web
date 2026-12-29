import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options,
}));

import { ConfigManager } from "@/modules/core/config";
import { QueryKeys } from "@/modules/core/query-keys";
import { useAddFragment } from "./add-fragment";

const PAGES = QueryKeys.posts.fragmentsInfinite("alice", 10);
const LIST = QueryKeys.posts.fragments("alice");
const row = (id: string) => ({ id, title: `Title ${id}`, body: `Body ${id}`, created: "2026-12-29", modified: "2026-12-29" });

let qc: QueryClient;

beforeEach(() => {
  qc = new QueryClient();
  ConfigManager.setQueryClient(qc);
  qc.setQueryData(PAGES, { pages: [{ data: [row("old")] }], pageParams: [0] });
  qc.setQueryData(LIST, [row("old")]);
});

// The server answers with the whole list, the newest snippet first.
it("a new snippet has the id the server gave it, so it can be edited and deleted", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ fragments: [row("new"), row("old")] })));
  const { mutationFn, onSuccess } = useAddFragment("alice", "token") as unknown as {
    mutationFn: (variables: object) => Promise<unknown>;
    onSuccess: (data: unknown, variables: object) => void;
  };
  const variables = { title: "Title new", body: "Body new" };
  onSuccess(await mutationFn(variables), variables);

  expect(qc.getQueryData(PAGES)).toMatchObject({ pages: [{ data: [row("new"), row("old")] }] });
  expect(qc.getQueryData(LIST)).toEqual([row("new"), row("old")]);
  vi.unstubAllGlobals();
});
