import { describe, expect, it } from "vitest";
import { imagesAfterEdit } from "@/utils/posting";

const A = "https://i.ecency.com/a.png";
const B = "https://i.ecency.com/b.png";
const H = "https://images.ecency.com/p/abc";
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
    [
      "one gets a size in HTML",
      { image: [`${H}?mode=fit&width=9`] },
      `![](${H}?mode=fit&width=9)`,
      `<img src="${H}?mode=fit&amp;width=9" width="50">`,
      [`${H}?mode=fit&width=9`]
    ],
    [
      "the list has it as HTML writes it",
      { image: [`${H}?mode=fit&amp;width=9`] },
      `<img src="${H}?mode=fit&amp;width=9">`,
      `![](${B})`,
      [B]
    ],
    [
      "the list has the cover as HTML writes it, and the text is another",
      { image: [`${H}?mode=fit&amp;width=9`, A] },
      `![](${A}) <img src="${H}?mode=fit&amp;width=9">`,
      `![](${A}) <img src="${H}?mode=fit&amp;width=9">!`,
      [`${H}?mode=fit&width=9`, A]
    ],
    [
      "the text has it so in Markdown",
      { image: [`${H}?mode=fit&amp;width=9`] },
      `![](${H}?mode=fit&amp;width=9)`,
      `![](${H}?mode=fit&width=9)`,
      [`${H}?mode=fit&width=9`]
    ],
    ["the list was cut short", { image: [A] }, `![](${A}?w=1)`, `![](${B})`, [B]]
  ])("%s", (_case, meta, before, now, expected) => {
    expect(imagesAfterEdit(meta, before, now)).toEqual(expected);
  });
});
