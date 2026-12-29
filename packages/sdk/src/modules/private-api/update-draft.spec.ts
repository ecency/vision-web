import { afterAll, expect, it, vi } from "vitest";
import { updateDraft } from "./requests";

const draft = { _id: "1", title: "A walk", body: "The new text" };
let answer: unknown;
vi.stubGlobal("fetch", vi.fn(async () => Response.json(answer)));
afterAll(() => void vi.unstubAllGlobals());

// The caller writes this list over the cached one, which holds the text from before.
it.each([
  ["the bare list", [draft]],
  ["an object with the list", { drafts: [draft] }],
])("gives the drafts as they are now when the service answers with %s", async (_name, body) => {
  answer = body;
  const { drafts } = await updateDraft("token", "1", "A walk", "The new text", "", {} as never);
  expect(drafts).toEqual([draft]);
});
