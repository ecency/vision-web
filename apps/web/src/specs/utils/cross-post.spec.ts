import { crossPostMessage, makeCrossPostMessage } from "../../utils/cross-post";
import { entryInstance1 } from "../test-helper";

describe("Cross post", () => {
  it("(1) Invalid", () => {
    expect(crossPostMessage("")).toMatchSnapshot();
    expect(crossPostMessage("lorem ipsum dolor sit amet")).toMatchSnapshot();
  });

  it("(1b) missing body does not throw", () => {
    expect(crossPostMessage(undefined)).toBeNull();
    expect(crossPostMessage(null)).toBeNull();
  });

  it("(2) Valid", () => {
    expect(
      crossPostMessage(
        "This is a cross post of [@foo/bar-baz](/hive-125125/@foo/bar-baz) by @romytokic.<br><br>This part is message to community."
      )
    ).toMatchSnapshot();
  });

  it("(3) Make cross post body", () => {
    expect(
      makeCrossPostMessage(entryInstance1, "foo", "lorem ipsum dolor sit amet")
    ).toMatchSnapshot();
  });

  it("(4) reads a header without a category and an author name with a dot", () => {
    expect(
      crossPostMessage("This is a cross post of [@foo.bar/a-b](/@foo.bar/a-b) by @some.one.<br><br>Hello there")
    ).toBe("Hello there");
  });

  it("(5) ignores a header that spans past its own brackets", () => {
    expect(crossPostMessage("This is a cross post of [@foo/bar] see (/@a/b) by @me.<br>text")).toBeNull();
    expect(crossPostMessage("This is a cross post of [@foo/bar](/@foo/bar) by @me and others.<br>text")).toBeNull();
  });

  it("(6) keeps all of the message and its marks: a page renders it", () => {
    const message = `**Rules**\n\n${"A long word on it. ".repeat(40)}\n\n[more](https://example.com/a)`;
    expect(
      crossPostMessage(`This is a cross post of [@foo/a](/@foo/a) by @me.<br><br>${message}`)
    ).toBe(message);
  });

  it("(7) is empty when nothing was written", () => {
    expect(crossPostMessage("This is a cross post of [@foo/a](/@foo/a) by @me.<br><br>")).toBe("");
  });
});
