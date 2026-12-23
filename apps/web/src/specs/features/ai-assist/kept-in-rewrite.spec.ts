import { describe, expect, it } from "vitest";
import { keepsPartsOf } from "@/features/shared/ai-assist/kept-in-rewrite";

const link = (address: string) => `See [this](${address}) and that.`;

describe("keepsPartsOf", () => {
  it.each([
    [link("https://e.com/page(one)"), link("https://e.com/page(one)")],
    [link("https://e.com/a\\_b"), link("https://e.com/a_b")],
    ["(see https://e.com/a)", "see https://e.com/a."],
    ['<img src="https://e.com/a.png?x=1&amp;y=2" />', "![](https://e.com/a.png?x=1&y=2)"],
    ["[https://e.com/a](https://e.com/a)", "https://e.com/a"],
    ["![photo][pic]\n\n[pic]: https://e.com/a.png", "![](https://e.com/a.png)"],
    ["see https://e.com/a\\_b now", "see https://e.com/a_b now"],
    ["One day.\n\nTwo days.\n\nThree days.\n\nFour days.", "One day. Two days. Three days. Four days."],
    ["nothing", "to lose"]
  ])("is true: %s -> %s", (post, answer) => expect(keepsPartsOf(post, answer)).toBe(true));

  it.each([
    [link("https://e.com/page(one)"), link("https://e.com/page(one)changed")],
    [link("https://e.com/page"), link("https://e.com/page2")],
    ["https://e.com/a https://e.com/a", "https://e.com/a"],
    ["![](https://e.com/a%5Cb.png)", "![](https://e.com/ab.png)"],
    [
      "![one](https://e.com/a.png) [two](https://e.com/b.png)",
      "[one](https://e.com/a.png) ![two](https://e.com/b.png)"
    ],
    ["![photo][pic]\n\n[pic]: https://e.com/a.png", "photo\n\n[pic]: https://e.com/a.png"],
    ["![photo](https://e.com/a.png)", "photo: https://e.com/a.png"],
    ['<img alt="" src="https://e.com/a.png">', "[photo](https://e.com/a.png)"]
  ])("is false: %s -> %s", (post, answer) =>
    expect(keepsPartsOf(post, answer)).toBe(false)
  );
});
