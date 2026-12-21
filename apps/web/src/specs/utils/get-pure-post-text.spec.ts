import { countPostWords, getPurePostText } from "../../utils/get-pure-post-text";

describe("getPurePostText", () => {
  it.each([
    ["an image", "before ![alt text](https://i.com/a.png) after", "before  after"],
    ["an image with brackets in its alt text", "a ![x [1] y](https://i.com/a.png) b", "a  b"],
    ["a link", "see [the docs](https://e.com/x) now", "see the docs now"],
    ["a link whose text spans lines", "[two\nlines](https://e.com)", "two\nlines"],
    ["a linked image", "[![alt](https://i.com/a.png)](https://e.com)", ""],
    ["list numbers", "1. one\n23. two", "one\ntwo"]
  ])("strips the markup of %s", (_, input, output) => {
    expect(getPurePostText(input)).toBe(output);
  });

  it("keeps the text of markup that is never closed", () => {
    expect(getPurePostText("a [b c")).toBe("a [b c");
    expect(getPurePostText("a ![b](c")).toBe("a ![b](c");
  });

  it("counts words without the markup", () => {
    expect(countPostWords("One [two three](https://e.com) ![skip me](https://i.com/a.png) **four**")).toBe(4);
  });
});
