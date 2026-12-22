import { describe, expect, it, vi } from "vitest";
import {
  decodeMessageEmojis,
  ensureEmojiDataReady,
  normalizeMessageEmojis
} from "@/features/chat/emoji-utils";

vi.mock("emoji-mart", () => ({ init: vi.fn() }));

describe("emoji in a message that is sent", () => {
  // Runs first: the names are loaded once per page.
  it("stay as typed before the names are loaded", () => {
    expect(normalizeMessageEmojis("nice 😂")).toBe("nice 😂");
  });

  it.each([
    ["one", "nice 😂", "nice :joy:"],
    ["several in a row", "great 😂😂🔥", "great :joy::joy::fire:"],
    ["with a variation selector", "I ❤️ this", "I :heart: this"],
    ["a skin tone, which no name has", "ok 👍🏽", "ok 👍🏽"],
    ["a plain symbol", "© 2026", "© 2026"],
    ["text", "a:b #1 *2* 100", "a:b #1 *2* 100"]
  ])("become names that every chat client knows: %s", async (_name, typed, sent) => {
    await ensureEmojiDataReady();
    expect(normalizeMessageEmojis(typed)).toBe(sent);
  });

  it.each(["👍🏽", "👨‍👩‍👧‍👦", "🏳️‍🌈", "👩🏽‍💻", "🇩🇪", "1️⃣", "😂👍🏽❤️©"])(
    "look the same to the reader: %s",
    async (typed) => {
      await ensureEmojiDataReady();
      expect(decodeMessageEmojis(normalizeMessageEmojis(typed))).toBe(typed);
    }
  );
});
