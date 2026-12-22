import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveReplyProps } from "@/server/chat-reply-parent";

// The quote above a reply is shown to everyone in the channel under the quoted
// person's name, so the server writes it from the message itself.
const ROOT = "root1";
const posts: Record<string, unknown> = {
  root1: { id: "root1", channel_id: "c1", user_id: "u1", root_id: "", message: "the first message" },
  reply1: { id: "reply1", channel_id: "c1", user_id: "u1", root_id: "root1", message: "a reply" },
  other: { id: "other", channel_id: "c1", user_id: "u1", root_id: "root9", message: "another thread" },
  secret: { id: "secret", channel_id: "c2", user_id: "u1", root_id: "", message: "elsewhere" }
};
const read = vi.fn();
const claim = { parent_username: "ecency", parent_message: "not what was said", link_url: "https://a.example" };
const resolve = (props: Record<string, string> | undefined, rootId: string | null = ROOT) =>
  resolveReplyProps({ props, channelId: "c1", rootId, read });

beforeEach(() => {
  read.mockReset();
  read.mockImplementation(async (path: string) => {
    if (path === "/users/u1") return { username: "bob" };
    const post = posts[path.replace("/posts/", "")];
    if (!post) throw new Error("not found");
    return post;
  });
});

describe("resolveReplyProps", () => {
  it.each([
    ["root1", "the first message"],
    ["reply1", "a reply"]
  ])("quotes %s as it was written", async (parent_id, message) => {
    expect(await resolve({ ...claim, parent_id })).toEqual({
      parent: posts[parent_id],
      props: { link_url: "https://a.example", parent_id, parent_username: "bob", parent_message: message }
    });
  });

  it.each(["other", "secret"])("drops the quote when the parent is %s", async (parent_id) => {
    expect(await resolve({ ...claim, parent_id })).toEqual({ props: { link_url: "https://a.example" } });
  });

  // Without the id, readers would be shown the previous message as the quoted one.
  it("keeps only the id when the parent cannot be read", async () => {
    expect(await resolve({ ...claim, parent_id: "missing" })).toEqual({
      props: { link_url: "https://a.example", parent_id: "missing" }
    });
  });

  it("still names the parent when its author cannot be read", async () => {
    const ok = read.getMockImplementation()!;
    read.mockImplementation(async (path: string) => {
      if (path === "/users/u1") throw new Error("down");
      return ok(path);
    });
    expect(await resolve({ ...claim, parent_id: "reply1" })).toEqual({
      parent: posts.reply1,
      props: { link_url: "https://a.example", parent_id: "reply1" }
    });
  });

  it("drops a quote from another channel, whatever thread the reply claims", async () => {
    expect(await resolve({ ...claim, parent_id: "secret" }, "secret")).toEqual({
      props: { link_url: "https://a.example" }
    });
  });

  it("drops a quote that names no parent, or sits outside a thread", async () => {
    expect(await resolve(claim)).toEqual({ props: { link_url: "https://a.example" } });
    expect(await resolve({ parent_id: "root1", parent_message: "x" }, null)).toEqual({ props: undefined });
    expect(read).not.toHaveBeenCalled();
  });

  it("reads nothing for a message that quotes nothing", async () => {
    expect(await resolve({ link_url: "https://a.example" })).toEqual({ props: { link_url: "https://a.example" } });
    expect(await resolve(undefined)).toEqual({ props: undefined });
    expect(read).not.toHaveBeenCalled();
  });
});
