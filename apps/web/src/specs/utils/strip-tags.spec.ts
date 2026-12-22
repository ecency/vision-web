import { stripTags } from "../../utils/strip-tags";

describe("Strip tags", () => {
  it("strip", () => {
    expect(stripTags("<script>javascript</script> lorem ipsum dolor sit")).toBe(
      "javascript lorem ipsum dolor sit"
    );
    expect(stripTags("<div>div</div> lorem ipsum <strong>dolor</strong> sit")).toBe(
      "div lorem ipsum dolor sit"
    );
  });

  it("keeps a sign that starts no tag", () => {
    expect(stripTags("1 < 2 and <b>3</b>")).toBe("1 < 2 and 3");
  });

  it("stays fast on openers that are never closed", () => {
    const started = performance.now();
    stripTags("<".repeat(60_000));
    expect(performance.now() - started).toBeLessThan(500);
  });

  it.each(["<<b>script>x", "<scr<b>ipt>x", "<script", "<<<b>>"])("leaves no tag of %j", (value) => {
    expect(stripTags(value)).not.toContain("<");
  });
});
