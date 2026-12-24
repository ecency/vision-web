import { expect, it } from "vitest";
import { withDecimalPoint } from "@/utils/decimal-point";

it.each([
  ["0,05", "0.05"],
  ["1,", "1."],
  [",5", ".5"],
  ["0.05", "0.05"],
  ["1,234.5", "1234.5"],
  ["1,234,567", "1234567"],
  // An input method that puts "2,50" in twice: no thousands.
  ["2.502,50", "2.50250"],
  ["1,234", "1234"],
  ["0,050", "0.050"],
  [".", "0."],
  [",", "0."],
  ["12", "12"],
  ["1,234 ", "1234"],
  ["100,000 BEE", "100000"],
  ["$1,234", "1234"],
  ["0,05 SWAP.HIVE", "0.05"],
  ["0,05 HIVE", "0.05"],
  ["", ""]
])("%j is %j", (typed, amount) => {
  expect(withDecimalPoint(typed)).toBe(amount);
});

// The box groups the thousands itself.
it.each([
  ["5,000", "5,00", "500"],
  ["5,000", "5,0000", "50000"],
  ["1,234,567", "1,234,56", "123456"],
  ["1,234", "1,234,", "1234."],
  ["1,234,567", "1,234,567,", "1234567."]
])("%j edited to %j is %j", (shown, typed, amount) => {
  expect(withDecimalPoint(typed, shown)).toBe(amount);
});
