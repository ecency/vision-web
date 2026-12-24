import { expect, it } from "vitest";
import { cleanShortText } from "@/utils/control-characters";

it("a wave keeps the tabs between words, not those that would make a code block of a line", () => {
  expect(cleanShortText(" \tFirst\n\t\tSecond\u0000\nAnna\t31")).toBe(" First\nSecond\nAnna\t31");
});
