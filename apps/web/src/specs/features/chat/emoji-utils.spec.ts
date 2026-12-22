import { beforeAll, describe, expect, it, vi } from "vitest";

// The picker first: emoji-mart prepares its data once, writing names of its own into what chat reads too.
describe.each([
  ["after an emoji picker was open elsewhere", true],
  ["when chat is the first to use emoji", false]
])("emoji in a message that is sent, %s", (_when, isPickerFirst) => {
  let utils: typeof import("@/features/chat/emoji-utils");
  beforeAll(async () => {
    vi.resetModules();
    if (isPickerFirst) {
      const [{ init }, { default: data }] = await Promise.all([import("emoji-mart"), import("@emoji-mart/data")]);
      await init({ data });
    }
    utils = await import("@/features/chat/emoji-utils");
    // Before the names are loaded, everything stays as typed.
    expect(utils.normalizeMessageEmojis("nice 😂")).toBe("nice 😂");
    await utils.ensureEmojiDataReady();
  });

  it.each([
    ["one", "nice 😂", "nice :joy:"],
    ["several in a row", "great 😂😂🔥", "great :joy::joy::fire:"],
    ["with a variation selector", "I ❤️ this", "I :heart: this"],
    ["a skin tone, which no name has", "ok 👍🏽", "ok 👍🏽"],
    ["a plain symbol", "© 2026", "© 2026"],
    ["text", "a:b #1 *2* 100", "a:b #1 *2* 100"]
  ])("become names that every chat client knows: %s", (_name, typed, sent) => {
    expect(utils.normalizeMessageEmojis(typed)).toBe(sent);
  });

  it.each(["👍🏽", "👨‍👩‍👧‍👦", "🏳️‍🌈", "👩🏽‍💻", "🇩🇪", "1️⃣", "😂👍🏽❤️©"])(
    "look the same to the reader: %s",
    (typed) => {
      expect(utils.decodeMessageEmojis(utils.normalizeMessageEmojis(typed))).toBe(typed);
    }
  );

  it("have the plain name as a reaction, whatever the skin tone", () => {
    expect(["👍", "👍🏽", "👩🏽‍💻"].map(utils.toMattermostEmojiName)).toEqual(["+1", "+1", "female-technologist"]);
  });
});
