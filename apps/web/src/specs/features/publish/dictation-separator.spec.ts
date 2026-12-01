import { describe, expect, test } from "vitest";
import { dictationInsertion, spliceDictation } from "@/app/publish/_hooks/dictation-separator";

/**
 * Dictation inserts repeatedly into a live document, so the text either side of the
 * caret is arbitrary: the spacing rule reads both sides.
 */
describe("dictationInsertion", () => {
  test("no leading space after opening punctuation or an opening quote", () => {
    expect(dictationInsertion("(", 1, "X")).toBe("X");
    expect(dictationInsertion('say "', 5, "X")).toBe("X");
  });

  test("an ASCII quote after opening punctuation opens", () => {
    expect(dictationInsertion('("', 2, "hello")).toBe("hello");
  });

  test("an ASCII quote followed by a word opens, even after punctuation", () => {
    expect(dictationInsertion('foo."bar', 4, "X")).toBe(" X ");
  });

  test("a quote is read the same from either side: after punctuation and before a word it opens", () => {
    // foo."bar: the caret after the quote must not push the transcript off it.
    expect(dictationInsertion('foo."bar', 5, "X")).toBe("X ");
  });

  test("after punctuation and before a word, a quote that matches an earlier one on the line closes", () => {
    const said = 'He said "Stop!"now';
    expect(dictationInsertion(said, 15, "please")).toBe(" please ");
    expect(dictationInsertion(said, 14, "X")).toBe(" X");
    // An apostrophe inside a word is not a quote to match.
    expect(dictationInsertion("don't say 'Stop!'now", 17, "X")).toBe(" X ");
    // An accent typed as a separate combining mark is still part of the word.
    expect(dictationInsertion("cafe\u0301's:'hello'", 9, "X")).toBe("X ");
    // Quotes on an earlier line do not count.
    expect(dictationInsertion('a "b\nfoo."bar', 10, "X")).toBe("X ");
  });

  test("after punctuation with no word after it, a quote closes", () => {
    expect(dictationInsertion('foo."', 5, "X")).toBe(" X");
    expect(dictationInsertion('foo." bar', 5, "X")).toBe(" X");
  });

  test("a quote between two words closes, from either side", () => {
    expect(dictationInsertion('"hi"there', 4, "X")).toBe(" X ");
    expect(dictationInsertion('"hi"there', 3, "X")).toBe(" X");
  });

  test("an apostrophe after a word stays on the transcript (possessive, contraction)", () => {
    expect(dictationInsertion("Jane's", 4, "Smith")).toBe(" Smith");
    expect(dictationInsertion("don't", 3, "X")).toBe(" X");
  });

  test("whitespace around the transcript is trimmed, so spaces never double", () => {
    expect(dictationInsertion("helloworld", 5, " foo \n")).toBe(" foo ");
  });

  test("an ASCII quote after a word closes, so no trailing space before it", () => {
    expect(dictationInsertion('"hi"', 3, "X")).toBe(" X");
  });

  test("no leading space at the start of the text", () => {
    expect(dictationInsertion("", 0, "hi")).toBe("hi");
  });

  test("no leading space after a space or a newline", () => {
    expect(dictationInsertion("hello ", 6, "hi")).toBe("hi");
    expect(dictationInsertion("hello\n", 6, "hi")).toBe("hi");
  });

  test("a leading space after a word", () => {
    expect(dictationInsertion("hello", 5, "hi")).toBe(" hi");
  });

  test("reads around the caret, not the end of the text", () => {
    expect(dictationInsertion("hello world", 6, "hi")).toBe("hi ");
    expect(dictationInsertion("hello world", 5, "hi")).toBe(" hi");
  });

  test("a trailing space before a word, so the transcript does not run onto it", () => {
    expect(dictationInsertion("alpha", 0, "hi")).toBe("hi ");
  });

  test("a trailing space before opening punctuation, a mention or a tag", () => {
    expect(dictationInsertion('"hi"', 0, "X")).toBe("X ");
    expect(dictationInsertion("(note)", 0, "X")).toBe("X ");
    expect(dictationInsertion("@alice", 0, "X")).toBe("X ");
    expect(dictationInsertion("#hive", 0, "X")).toBe("X ");
  });

  test("no trailing space before closing punctuation", () => {
    expect(dictationInsertion("(note)", 5, "X")).toBe(" X");
    expect(dictationInsertion("done.", 4, "X")).toBe(" X");
  });

  test("no trailing space before punctuation or whitespace", () => {
    expect(dictationInsertion("Hello, world", 5, "hi")).toBe(" hi");
    expect(dictationInsertion("a b", 1, "hi")).toBe(" hi");
  });

  test("letters outside the basic plane count as words on both sides", () => {
    // Two UTF-16 code units each: a single-unit check missed them.
    expect(dictationInsertion("\u{1D49C}lpha", 0, "hi")).toBe("hi ");
    expect(dictationInsertion("\u{10400}", 0, "hi")).toBe("hi ");
    expect(dictationInsertion("x\u{1D49C}", 3, "hi")).toBe(" hi");
  });
});

describe("spliceDictation", () => {
  test("inserts at the caret and returns the caret after the transcript", () => {
    expect(spliceDictation("alpha beta", 5, "hi")).toEqual({ value: "alpha hi beta", caret: 8 });
  });

  test("a caret past the end (stale selection) appends instead of throwing text away", () => {
    expect(spliceDictation("alpha", 99, "hi")).toEqual({ value: "alpha hi", caret: 8 });
  });
});
