import { describe, it, expect, vi, beforeEach } from "vitest";

const mockMmUserFetch = vi.fn();
const mockGetOwner = vi.fn();
const mockSetOwner = vi.fn();

class FakeMattermostError extends Error {
  constructor(public status: number) {
    super(`status ${status}`);
  }
}
const mockFindUser = vi.fn();
const mockPrivacy = vi.fn();
const mockCheckDmFanout = vi.fn();
const mockCallRPC = vi.fn();

vi.mock("@ecency/sdk/hive", () => ({
  callRPC: (...args: unknown[]) => mockCallRPC(...args)
}));

const mockExemptIds = vi.fn(async () => new Set<string>());

vi.mock("@/server/mattermost", () => ({
  chatBanResponse: () => null,
  getDmFanoutExemptUserIds: () => mockExemptIds(),
  getGroupOwnerId: (...args: unknown[]) => mockGetOwner(...args),
  setGroupOwnerId: (...args: unknown[]) => mockSetOwner(...args),
  getMattermostTeamId: () => "team-1",
  isMattermostNotFoundError: (error: unknown) =>
    error instanceof FakeMattermostError && error.status === 404,
  lookupMattermostUser: (...args: unknown[]) => mockFindUser(...args),
  getMattermostTokenFromCookies: () => Promise.resolve("test-token"),
  handleMattermostError: () => ({ status: 500 }),
  mmUserFetch: (...args: unknown[]) => mockMmUserFetch(...args)
}));

vi.mock("@/server/chat-dm-privacy", () => ({
  getDmPrivacyRejection: (...args: unknown[]) => mockPrivacy(...args)
}));

vi.mock("@/server/chat-dm-fanout", async () => {
  const actual = await vi.importActual<typeof import("@/server/chat-dm-fanout")>(
    "@/server/chat-dm-fanout"
  );
  return {
    dmFanoutLimitFor: actual.dmFanoutLimitFor,
    checkDmFanout: (...args: unknown[]) => mockCheckDmFanout(...args)
  };
});

const ESTABLISHED = Date.now() - 30 * 24 * 3_600_000;

function request(body: unknown) {
  return { json: async () => body } as never;
}

function createCalls() {
  return mockMmUserFetch.mock.calls.filter(([path]) => path === "/channels/group");
}

describe("POST /api/mattermost/group", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    mockFindUser.mockImplementation((name: string) =>
      Promise.resolve({ id: `id-${name}`, username: name })
    );
    mockPrivacy.mockResolvedValue(null);
    mockCallRPC.mockImplementation((_method: string, [names]: [string[]]) =>
      Promise.resolve(names.map((name) => ({ name })))
    );
    mockCheckDmFanout.mockResolvedValue({
      allowed: true,
      recipients: 2,
      limit: 20,
      retryAfterSeconds: 0
    });
  });

  it("creates the group with the sender and every member", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["@Bob", "carol", "bob", "alice"] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ channelId: "group-1" });
    expect(JSON.parse(createCalls()[0][2].body)).toEqual(["me", "id-bob", "id-carol"]);
  });

  it("shows the group again for its creator, who may have closed it", async () => {
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      if (path === "/users/me/preferences") return Promise.resolve([]);
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    const { POST } = await import("@/app/api/mattermost/group/route");

    await POST(request({ usernames: ["bob", "carol"] }));

    const pref = mockMmUserFetch.mock.calls.find(([path]) => path === "/users/me/preferences");
    expect(JSON.parse(pref![2].body)).toEqual([
      { user_id: "me", category: "group_channel_show", name: "group-1", value: "true" }
    ]);
  });

  it("makes the creator the owner when the group did not exist before", async () => {
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path.startsWith("/teams/team-1/channels/name/")) {
        return Promise.reject(new FakeMattermostError(404));
      }
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      if (path === "/users/me/preferences") return Promise.resolve([]);
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    mockGetOwner.mockResolvedValue(null);
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(200);
    const lookup = mockMmUserFetch.mock.calls.find(([path]) => path.startsWith("/teams/"));
    expect(lookup![0]).toMatch(/^\/teams\/team-1\/channels\/name\/[0-9a-f]{40}\?include_deleted=true$/);
    expect(mockSetOwner).toHaveBeenCalledWith("group-1", "me");
  });

  it("does not make someone the owner of a group that already existed", async () => {
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path.startsWith("/teams/team-1/channels/name/")) return Promise.resolve({ id: "group-1" });
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      if (path === "/users/me/preferences") return Promise.resolve([]);
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    mockGetOwner.mockResolvedValue(null);
    const { POST } = await import("@/app/api/mattermost/group/route");

    await POST(request({ usernames: ["bob", "carol"] }));

    expect(mockSetOwner).not.toHaveBeenCalled();
  });

  it("makes nobody the owner when it cannot tell whether the group existed", async () => {
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path.startsWith("/teams/team-1/channels/name/")) {
        return Promise.reject(new FakeMattermostError(503));
      }
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(200);
    expect(mockSetOwner).not.toHaveBeenCalled();
  });

  it("still creates the group when recording the owner fails", async () => {
    mockMmUserFetch.mockImplementation((path: string) => {
      if (path === "/users/me") {
        return Promise.resolve({ id: "me", username: "alice", create_at: ESTABLISHED });
      }
      if (path.startsWith("/teams/team-1/channels/name/")) {
        return Promise.reject(new FakeMattermostError(404));
      }
      if (path === "/channels/group") return Promise.resolve({ id: "group-1" });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    mockGetOwner.mockResolvedValue(null);
    mockSetOwner.mockRejectedValue(new Error("down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ channelId: "group-1" });
    // Tried twice, since creation is the only moment ownership is written.
    expect(mockSetOwner).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("still answers with the group when reopening it fails", async () => {
    // The default mock rejects the preference write.
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ channelId: "group-1" });
  });

  it("counts every member against the fan-out limit", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");

    await POST(request({ usernames: ["bob", "carol", "dave"] }));

    expect(mockCheckDmFanout.mock.calls[0][0]).toMatchObject({
      userId: "me",
      recipients: ["id-bob", "id-carol", "id-dave"]
    });
  });

  it("adds Esie to the group without counting it against the fan-out limit", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockExemptIds.mockResolvedValueOnce(new Set(["id-esie"]));

    await POST(request({ usernames: ["bob", "esie", "carol"] }));

    expect(mockCheckDmFanout.mock.calls[0][0]).toMatchObject({ recipients: ["id-bob", "id-carol"] });
    expect(JSON.parse(createCalls()[0][2].body)).toEqual(["me", "id-bob", "id-esie", "id-carol"]);
  });

  it("rejects fewer than two or more than seven other people", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");

    // Only one other person once the sender and duplicates are removed.
    const tooFew = await POST(request({ usernames: ["bob", "BOB", "alice"] }));
    const tooMany = await POST(
      request({ usernames: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"] })
    );

    expect(tooFew.status).toBe(400);
    expect(tooMany.status).toBe(400);
    expect(createCalls()).toHaveLength(0);
  });

  it("rejects a malformed body", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");

    expect((await POST(request({ usernames: "bob,carol" }))).status).toBe(400);
    expect((await POST(request({ usernames: ["bob", 7] }))).status).toBe(400);
    expect((await POST(request(null))).status).toBe(400);
  });

  it("names the members who are not on chat", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockFindUser.mockImplementation((name: string) =>
      Promise.resolve(name === "ghost" ? null : { id: `id-${name}`, username: name })
    );

    const res = await POST(request({ usernames: ["bob", "ghost"] }));

    expect(res.status).toBe(404);
    expect((await res.json()).missing).toEqual(["ghost"]);
    expect(createCalls()).toHaveLength(0);
  });

  it("names the members who have a chat account but no Hive account", async () => {
    mockCallRPC.mockResolvedValue([{ name: "bob" }]);
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "Ghost"] }));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: "@ghost is not a Hive account.",
      missing: ["ghost"]
    });
    const [method, params, , , , validate] = mockCallRPC.mock.calls[0];
    expect([method, params]).toEqual(["condenser_api.get_accounts", [["bob", "ghost"]]]);
    // A malformed answer makes the client ask the next node.
    expect(validate({})).toBe(false);
    expect(validate([])).toBe(true);
    expect(mockPrivacy).not.toHaveBeenCalled();
    expect(createCalls()).toHaveLength(0);
  });

  it("creates nothing when Hive cannot confirm the accounts", async () => {
    mockCallRPC.mockRejectedValue(new Error("all nodes failed"));
    const { POST } = await import("@/app/api/mattermost/group/route");

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(503);
    expect(mockPrivacy).not.toHaveBeenCalled();
    expect(createCalls()).toHaveLength(0);
  });

  it("refuses the whole group when any member does not accept DMs", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockPrivacy.mockImplementation((user: { username: string }) =>
      Promise.resolve(
        user.username === "carol"
          ? { error: "nope", privacy_level: "none", target_username: "carol" }
          : null
      )
    );

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(403);
    expect((await res.json()).rejections).toHaveLength(1);
    expect(mockCheckDmFanout).not.toHaveBeenCalled();
    expect(createCalls()).toHaveLength(0);
  });

  it("refuses a new account a group larger than its cap without recording anyone", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockMmUserFetch.mockImplementation((path: string) =>
      path === "/users/me"
        ? Promise.resolve({ id: "me", username: "alice", create_at: Date.now() - 60_000 })
        : Promise.resolve({ id: "group-1" })
    );

    const res = await POST(request({ usernames: ["a1", "a2", "a3", "a4", "a5", "a6"] }));

    expect(res.status).toBe(403);
    expect(mockCheckDmFanout).not.toHaveBeenCalled();
    expect(createCalls()).toHaveLength(0);
  });

  it("answers 429 and creates nothing once the cap is reached", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockCheckDmFanout.mockResolvedValue({
      allowed: false,
      recipients: 19,
      limit: 20,
      retryAfterSeconds: 600
    });

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("600");
    expect(createCalls()).toHaveLength(0);
  });

  // In a group every member can write to every other, so a followers-only
  // member must follow all of them, not just the creator.
  it("checks each member's privacy against every other participant", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");

    await POST(request({ usernames: ["bob", "carol"] }));

    const calls = mockPrivacy.mock.calls.map(([user, senders]) => [user.username, senders]);
    expect(calls).toEqual([
      ["bob", ["alice", "carol"]],
      ["carol", ["alice", "bob"]]
    ]);
  });

  it("reports an upstream failure instead of calling members missing", async () => {
    const { POST } = await import("@/app/api/mattermost/group/route");
    mockFindUser.mockRejectedValue(new Error("timeout"));

    const res = await POST(request({ usernames: ["bob", "carol"] }));

    expect(res.status).toBe(500);
    expect(createCalls()).toHaveLength(0);
  });
});
