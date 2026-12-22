// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mattermost replaces the whole props map on a write, so a request that
// changes nothing must not write one.
vi.mock("@/server/chat-user-lock", () => ({
  ChatUserBusyError: class extends Error {},
  withChatUserLock: (_id: string, run: (signal?: AbortSignal) => unknown) => run()
}));

let props: Record<string, string>;
const writes: string[] = [];

describe("chat settings that are already as asked", () => {
  beforeEach(() => {
    vi.stubEnv("MATTERMOST_BASE_URL", "https://chat.example/api/v4");
    vi.stubEnv("MATTERMOST_ADMIN_TOKEN", "x");
    writes.length = 0;
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") writes.push(String(init.body));
      return Response.json({ id: "u1", props });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("are not written again", async () => {
    const { setUserDmPrivacy, addUserLeftChannel } = await import("@/server/mattermost");
    props = {};
    await setUserDmPrivacy("u1", "all");
    expect(writes).toEqual([]);
    const names = await propNames();
    props = { [names.privacy]: "none", [names.left]: '["hive-1"]' };
    writes.length = 0;
    await setUserDmPrivacy("u1", "none");
    await addUserLeftChannel("u1", "hive-1");
    expect(writes).toEqual([]);
  });

  it("are written when they change", async () => {
    const { setUserDmPrivacy, addUserLeftChannel } = await import("@/server/mattermost");
    props = {};
    await setUserDmPrivacy("u1", "none");
    await addUserLeftChannel("u1", "hive-1");
    expect(writes).toHaveLength(2);
  });
});

/** The two prop names, as the writes themselves spell them. */
async function propNames() {
  const { setUserDmPrivacy, addUserLeftChannel } = await import("@/server/mattermost");
  props = {};
  writes.length = 0;
  await setUserDmPrivacy("u1", "none");
  await addUserLeftChannel("u1", "hive-1");
  const [privacy, left] = writes.map((body) => Object.keys(JSON.parse(body).props)[0]);
  return { privacy, left };
}
