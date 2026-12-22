import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseBroadcastMutation = vi.hoisted(() => vi.fn((..._args: any[]) => ({})));
vi.mock("@/modules/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core")>()),
  useBroadcastMutation: mockUseBroadcastMutation
}));

import { useComment } from "./mutations/use-comment";
import { useUpdateReply } from "./mutations/use-update-reply";

// The chain takes beneficiaries in byte order only. A browser in Czech sorts "ch" after "h", one in
// Danish sorts "aa" after "z".
describe.each([
  ["useComment", useComment],
  ["useUpdateReply", useUpdateReply]
])("%s", (_name, hook) => {
  const compare = String.prototype.localeCompare;
  beforeEach(() => {
    mockUseBroadcastMutation.mockClear();
    vi.spyOn(String.prototype, "localeCompare").mockImplementation(function (this: string, other: string) {
      return compare.call(this, other, "cs");
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("sorts beneficiaries by bytes in a browser with another alphabet", () => {
    (hook as any)("alice", { adapter: {} });
    const operations = mockUseBroadcastMutation.mock.calls[0][2]({
      author: "alice", permlink: "p", parentAuthor: "", parentPermlink: "hive-1", title: "t", body: "b", jsonMetadata: {},
      options: { beneficiaries: [{ account: "ecency", weight: 1 }, { account: "chris", weight: 2 }] }
    });
    const options = operations.find(([name]: [string]) => name === "comment_options")[1];
    expect(options.extensions[0][1].beneficiaries.map((b: any) => b.account)).toEqual(["chris", "ecency"]);
  });
});
