import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchAsUser = vi.fn();

vi.mock("@/server/mattermost", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/mattermost")>()),
  getMattermostTokenFromCookies: () => Promise.resolve("test-token"),
  mmUserFetch: (...args: unknown[]) => fetchAsUser(...args),
  getMattermostCommunityModerationContext: async () => ({
    channel: { id: "c1", type: "D" },
    currentUser: await fetchAsUser("/users/me"),
    canModerate: true
  }),
  getGroupOwnerId: async () => "me",
  lookupMattermostUser: async (username: string) => ({ id: username, username })
}));

let channelType = "G";
const until = Date.now() + 3_600_000;
const banned = {
  id: "me",
  username: "alice",
  props: { ecency_chat_banned_until: String(until), ecency_chat_ban_reason: "spray" }
};
const params = { params: Promise.resolve({ channelId: "c1", postId: "p1" }) };
const request = (method: string, body: unknown) =>
  new Request("http://x", { method, body: JSON.stringify(body) }) as never;

const routes: Array<[string, () => Promise<Response>]> = [
  ["a message", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/route")).POST(
      request("POST", { message: "hi" }),
      params
    )],
  ["a channel membership", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/join/route")).POST(request("POST", {}), params)],
  ["an edit", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/[postId]/route")).PATCH(
      request("PATCH", { message: "new" }),
      params
    )],
  ["a new group", async () =>
    (await import("@/app/api/mattermost/group/route")).POST(request("POST", { usernames: ["bob", "carol"] }))],
  ["a group name", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/name/route")).PUT(request("PUT", { name: "hi" }), params)],
  ["a new direct message", async () =>
    (await import("@/app/api/mattermost/direct/route")).POST(request("POST", { username: "bob" }))],
  ["a reaction", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/[postId]/reactions/route")).POST(
      request("POST", { emoji: "smile" }),
      params
    )],
  ["a pin", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/[postId]/pin/route")).POST(
      request("POST", {}),
      params
    )],
  ["a reaction's removal", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/[postId]/reactions/route")).DELETE(
      request("DELETE", { emoji: "smile" }),
      params
    )],
  ["an unpin", async () =>
    (await import("@/app/api/mattermost/channels/[channelId]/posts/[postId]/pin/route")).DELETE(
      request("DELETE", {}),
      params
    )]
];

describe("an account banned from chat", () => {
  beforeEach(() => {
    fetchAsUser.mockReset();
    fetchAsUser.mockImplementation(async (path: string) => {
      if (path === "/users/me") return banned;
      if (path === "/posts/p1") return { id: "p1", channel_id: "c1" };
      if (path === "/channels/c1") return { id: "c1", type: channelType, header: "" };
      return {};
    });
  });

  it.each(routes)("cannot make %s", async (name, call) => {
    channelType = name === "a channel membership" ? "O" : "G";
    const res = await call();
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      bannedUntil: until,
      reason: "spray",
      prop: "ecency_chat_banned_until"
    });
    expect(fetchAsUser.mock.calls.filter(([, , init]) => init?.method)).toEqual([]);
  });
});
