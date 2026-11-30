import { afterEach, describe, expect, test } from "vitest";
import { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { PublishStarterKit } from "@/features/tiptap-editor/extensions/publish-starter-kit";
import { PublishImage } from "@/features/tiptap-editor/extensions/publish-image";
import { insertDictation } from "@/app/publish/_hooks/insert-dictation";

/**
 * The publish editor's dictation insert, on a real TipTap document. The leading
 * space was handled; nothing looked at what follows the caret, so dictating in
 * front of a word ran the transcript onto it.
 */
let editor: Editor | null = null;

function editorWith(html: string, caret: number): Editor {
  editor = new Editor({ extensions: [PublishStarterKit, PublishImage], content: html });
  editor.commands.setTextSelection(caret);
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe("insertDictation (publish editor)", () => {
  test("a trailing space before a word", () => {
    const e = editorWith("<p>I agree</p>", 1);
    insertDictation(e, "Great point");
    expect(e.getText()).toBe("Great point I agree");
  });

  test("no trailing space before punctuation", () => {
    const e = editorWith("<p>Hello, world</p>", 6);
    insertDictation(e, "there");
    expect(e.getText()).toBe("Hello there, world");
  });

  test("no trailing space before whitespace or at the end of the block", () => {
    const e = editorWith("<p>a b</p>", 2);
    insertDictation(e, "x");
    expect(e.getText()).toBe("a x b");

    const end = editorWith("<p>alpha</p>", 6);
    insertDictation(end, "beta");
    expect(end.getText()).toBe("alpha beta");
  });

  test("no trailing space before a hard break", () => {
    const e = editorWith("<p>alpha<br>beta</p>", 6);
    insertDictation(e, "one");
    expect(e.getHTML()).toBe("<p>alpha one<br>beta</p>");
  });

  test("a letter outside the basic plane counts as a word", () => {
    const e = editorWith("<p>\u{1D49C}lpha</p>", 1);
    insertDictation(e, "hi");
    expect(e.getText()).toBe("hi \u{1D49C}lpha");
  });

  test("no leading space at the start of a block, one after text", () => {
    const start = editorWith("<p></p>", 1);
    insertDictation(start, "hi");
    expect(start.getText()).toBe("hi");
  });

  test("consecutive segments run on with one space between them", () => {
    const e = editorWith("<p>alpha beta</p>", 6);
    insertDictation(e, "one");
    insertDictation(e, "two");
    expect(e.getText()).toBe("alpha one two beta");
  });

  test("a transcript is inserted as text, never parsed as markup", () => {
    const e = editorWith("<p></p>", 1);
    insertDictation(e, "use <b>bold</b> if a < b");
    expect(e.getText()).toBe("use <b>bold</b> if a < b");
  });

  test("a space before opening punctuation, a mention or a tag", () => {
    // The rule is "space unless whitespace or closing punctuation follows", so
    // the transcript never runs onto a quote, bracket, @user or #tag.
    for (const [after, want] of [
      ['"hi"', 'X "hi"'],
      ["(note)", "X (note)"],
      ["@alice", "X @alice"],
      ["#hive", "X #hive"]
    ]) {
      const e = editorWith(`<p>${after}</p>`, 1);
      insertDictation(e, "X");
      expect(e.getText()).toBe(want);
      e.destroy();
    }
    editor = null;
  });

  test("no space before closing punctuation", () => {
    for (const [html, caret, want] of [
      ["<p>(note)</p>", 6, "(note X)"],
      ["<p>done.</p>", 5, "done X."],
      ["<p>wow!</p>", 4, "wow X!"]
    ] as const) {
      const e = editorWith(html, caret);
      insertDictation(e, "X");
      expect(e.getText()).toBe(want);
      e.destroy();
    }
    editor = null;
  });

  test("a selected block node gets no spaces around the transcript", () => {
    // Next to a block (video, divider) the neighbours are whole paragraphs; the
    // insert becomes its own paragraph and must not be padded on either side.
    const e = editorWith("<p>ab</p><hr><p>cd</p>", 1);
    const hrPos = e.state.doc.child(0).nodeSize;
    e.view.dispatch(e.state.tr.setSelection(NodeSelection.create(e.state.doc, hrPos)));
    insertDictation(e, "X");
    expect(e.getHTML()).toContain("<p>X</p>");
  });

  test("whitespace around the transcript is trimmed in the editor too", () => {
    const e = editorWith("<p>helloworld</p>", 6);
    insertDictation(e, " foo \n");
    expect(e.getText()).toBe("hello foo world");
  });

  test("an inline image next to the caret counts as content on both sides", () => {
    const e = editorWith('<p>a<img src="https://e.com/x.png">b</p>', 3);
    insertDictation(e, "X");
    expect(e.getHTML()).toContain('<img src="https://e.com/x.png"> X b');

    const before = editorWith('<p>a<img src="https://e.com/x.png">b</p>', 2);
    insertDictation(before, "Y");
    expect(before.getHTML()).toContain('a Y <img');
  });

  test("a quote split off by formatting is still read with its neighbours", () => {
    const after = editorWith('<p>hello<strong>"</strong></p>', 7);
    insertDictation(after, "world");
    expect(after.getText()).toBe('hello" world');

    const opening = editorWith('<p>foo.<strong>"</strong>bar</p>', 5);
    insertDictation(opening, "X");
    expect(opening.getText()).toBe('foo. X "bar');
  });
});
