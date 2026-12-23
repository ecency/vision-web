import { diff_match_patch } from "diff-match-patch";
import { describe, expect, it, vi } from "vitest";
import type { Entry } from "@/entities";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));

const { EntryBodyManagement } = await import("@/features/entry-management");
const builder = EntryBodyManagement.EntryBodyManager.shared.builder();
const text = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(10);
const code = "```\nif (x) {\n\treturn 1;\n}\n```";

/** What the chain has after the edit: a patch is applied to the stored body, anything else replaces it. */
const stored = (old: string, next: string) => {
  const sent = builder.buildPatchFrom({ body: old } as Entry, next);
  const dmp = new diff_match_patch();
  return sent.startsWith("@@") ? dmp.patch_apply(dmp.patch_fromText(sent), old)[0] : sent;
};

describe("an edited post is stored as it was written", () => {
  it.each([
    ["an emoji for one like it", "😀", "😁"],
    ["an emoji for another", "😀", "🚀"],
    ["a flag", "🇱🇹", "🇱🇻"],
    ["a skin tone", "👍🏻", "👍🏿"]
  ])("%s", (_what, before, after) => {
    expect(stored(`${text}${before} ${text}`, `${text}${after} ${text}`)).toBe(
      `${text}${after} ${text}`
    );
  });

  it("with the tabs it had", () => {
    const old = `${text}\n${code}\n${text}`;
    const next = old.replace("Lorem ipsum", "Lorem Ipsum");
    expect(stored(old, next)).toBe(next);
  });

  it("as a patch when that is shorter", () => {
    expect(builder.buildPatchFrom({ body: text } as Entry, `${text}!`)).toMatch(/^@@/);
  });
});

it("a new post keeps its tabs, and no other control characters", () => {
  expect(builder.buildClearBody(`Anna\t31\u0000\u0008\u000b\u009f\r\n${code}`)).toBe(
    `Anna\t31\r\n${code}`
  );
});
