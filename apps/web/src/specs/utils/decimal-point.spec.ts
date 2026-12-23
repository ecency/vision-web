import { expect, it } from "vitest";
import { withDecimalPoint } from "@/utils/decimal-point";

it.each([
  ["0,05", "0.05"],
  ["1,", "1."],
  [",5", ".5"],
  ["0.05", "0.05"],
  ["1,234.5", "1234.5"],
  ["1,234,567", "1234567"],
  ["12", "12"],
  ["", ""]
])("%j is %j", (typed, amount) => {
  expect(withDecimalPoint(typed)).toBe(amount);
});
