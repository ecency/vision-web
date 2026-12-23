import { describe, expect, it } from "vitest";
import { isWholePost, keepsPartsOf } from "@/features/shared/ai-assist/kept-in-rewrite";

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
    [
      "One day.\n\nTwo days.\n\nThree days.\n\nFour days.",
      "One day. Two days. Three days. Four days."
    ],
    ["see https://e.com and more", "see https://e.com/ and more"],
    ["see www.e.com/a and more", "see [www.e.com/a](https://www.e.com/a) and more"],
    [
      "One day.\n\nTwo days.\n\nThree days.\n\nFour days.",
      "One day.\nTwo days.\nThree days.\nFour days."
    ],
    ["Eine Reise.\n\nДва дня.\n\n三天。\n\nEnde.", "Eine Reise. Два дня. 三天。 Ende."],
    ["nothing", "to lose"]
  ])("is true: %s -> %s", (post, answer) => expect(keepsPartsOf(post, answer)).toBe(true));

  it.each([
    [link("https://e.com/page(one)"), link("https://e.com/page(one)changed")],
    [link("https://e.com/page"), link("https://e.com/page2")],
    ["https://e.com/a https://e.com/a", "https://e.com/a"],
    ["https://e.com/account", "https://e.com/account/"],
    ["```\nif ok:\n    send()\n```", "```\nif ok:\nsend()\n```"],
    [
      "Some words before it.\n\n```\none\ntwo\nthree\n```\n\nSome words after it.",
      "Some words before it.\n\n```\none\n```\n\nSome words after it."
    ],
    [
      "Some words before it.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\nSome words after it.",
      "Some words before it.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nSome words after it."
    ],
    ["a b c d e f g h i j k l m n o p q r s t InternationalTransfer", "InternationalTransfer"],
    [`Pay Bob 100 by Friday.${"<br>".repeat(15)}Reply YES`, `OK${"<br>".repeat(15)}Done`],
    [
      "- Keep this first paragraph with its context.\n\n  Pay to the other account by Friday.",
      "- Keep this first paragraph with its context. Please read it."
    ],
    [
      "Keep this first paragraph with its context.\n\nPay to the other account by Friday.",
      "Keep this first paragraph with its context. Please read it carefully."
    ],
    ["[pay](https://e.com/pay)", "[pay](http://e.com/pay)"],
    [
      [1, 2, 3, 4, 5, 6].map((n) => `Invoice ${n} due Monday`).join("\n\n"),
      "Invoice 1 due Monday ".repeat(4)
    ],
    [
      `${"long words ".repeat(150)}\n\nMeet at noon.\n\nBring some water.\n\nCall Anna.`,
      "long words ".repeat(150)
    ],
    ["Some words here\n\n```\ncode\n```", "Some words here\n\nSome words here"],
    ["Some words here\n\n| a | b |\n|---|---|\n| 1 | 2 |", "Some words here\n\nSome words here"],
    ["![](https://e.com/a%5Cb.png)", "![](https://e.com/ab.png)"],
    [
      "![one](https://e.com/a.png) [two](https://e.com/b.png)",
      "[one](https://e.com/a.png) ![two](https://e.com/b.png)"
    ],
    ["![photo][pic]\n\n[pic]: https://e.com/a.png", "photo\n\n[pic]: https://e.com/a.png"],
    ["![photo](https://e.com/a.png)", "photo: https://e.com/a.png"],
    ['<img alt="" src="https://e.com/a.png">', "[photo](https://e.com/a.png)"]
  ])("is false: %s -> %s", (post, answer) => expect(keepsPartsOf(post, answer)).toBe(false));
});

it.each([
  "- First item\n\n- Second item\n\n  more of it",
  "- One\n  - Two\n    - Three\n\n1. Four\n\n   > Five",
  "| a | b |\n| - | - |\n| 1 | 2 |\n\n```\ncode\n```",
  "<center>\n\n# Title\n\n![](https://e.com/a.png)\n\n</center>\n\n---\n\n**x**",
  "<table><tr><td><p>One</p><ul><li>Two</li></ul></td></tr></table>",
  ""
])("a post that nobody changed is whole: %j", (post) => {
  expect(isWholePost(post, post.trim())).toBe(true);
  expect(keepsPartsOf(post, post)).toBe(true);
});
