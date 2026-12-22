import { readdirSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { cssUrl } from "@/utils/css-url";

const layers = (value: string) => {
  const el = document.createElement("div");
  el.style.backgroundImage = value;
  return el.style.backgroundImage;
};

describe("cssUrl", () => {
  it("keeps an ordinary address as it is", () => {
    expect(cssUrl("https://i.ecency.com/p/abc?width=1&height=2")).toBe('url("https://i.ecency.com/p/abc?width=1&height=2")');
    expect(cssUrl("https://i.ecency.com/a(1),b.png")).toBe('url("https://i.ecency.com/a(1),b.png")');
  });

  it("cannot be closed by the address", () => {
    for (const address of ['https://a.example/x"),url("https://b.example/t', "https://a.example/x\\", "https://a.example/x\ny"]) {
      const css = cssUrl(address);
      expect(css.slice(5, -2)).not.toMatch(/["\\\n\r\f]/);
      expect(layers(css)).not.toContain("url(\"https://b.example");
    }
  });

  it("is nothing without an address", () => {
    expect(cssUrl(undefined)).toBeUndefined();
    expect(cssUrl("")).toBeUndefined();
    // A draft's metadata can hold anything.
    expect(cssUrl(42 as never)).toBeUndefined();
  });

  it("is what every background built from data uses", () => {
    const src = path.resolve(__dirname, "../..");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith(".tsx") && !file.startsWith("specs")
    );
    const raw = files.filter((file) => /url\(\s*["']?\$\{/.test(readFileSync(path.join(src, file), "utf8")));
    expect(raw).toEqual([]);
  });
});
