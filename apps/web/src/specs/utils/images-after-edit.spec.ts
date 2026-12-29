import { describe, expect, it } from "vitest";
import { imagesAfterEdit } from "@/utils/posting";

const A = "https://i.ecency.com/a.png";
const B = "https://i.ecency.com/b.png";
const COVER = "https://i.ecency.com/cover.png";

describe("the pictures of a post whose text was changed", () => {
  it.each([
    ["one is replaced", { image: [A] }, `![](${A})`, `![](${B})`, [B]],
    ["one is added", { image: [A] }, `![](${A})`, `![](${B}) ![](${A})`, [A, B]],
    [
      "the text keeps them",
      { image: [B, A] },
      `![](${A}) ![](${B})`,
      `![](${A}) ![](${B})!`,
      [B, A]
    ],
    ["the cover is not in the text", { image: [COVER, A] }, `![](${A})`, "none", [COVER]],
    ["the list was empty", {}, "none", `![](${A})`, [A]],
    ["there was no list", null, `![](${A})`, `![](${A})`, [A]],
    ["the list was one address", { image: A as never }, `![](${A})`, `![](${B})`, [B]],
    ["the list was cut short", { image: [A] }, `![](${A}?w=1)`, `![](${B})`, [B]]
  ])("%s", (_case, meta, before, now, expected) => {
    expect(imagesAfterEdit(meta, before, now)).toEqual(expected);
  });
});
