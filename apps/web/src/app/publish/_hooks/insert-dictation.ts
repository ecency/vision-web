import type { Editor } from "@tiptap/core";
import type { Node as PMNode, ResolvedPos } from "@tiptap/pm/model";
import { dictationInsertionBetween } from "./dictation-separator";

/**
 * Leaves as the spacing rule should see them. A hard break separates like a
 * newline; any other inline leaf (image, mention, emoji) is content, like a word.
 * textBetween's default renders leaves as "", which made an inline image next to the
 * caret look like the edge of the block and ran the transcript onto it.
 */
const leafText = (node: PMNode) => (node.type.name === "hardBreak" ? "\n" : "x");

/**
 * The plain text of the caret's own textblock on one side, read across mark
 * boundaries (a bold quote is still a quote next to a word). Outside a textblock
 * (a selected video or divider) the neighbour is a whole block, which separates by
 * itself, so it reads as a newline.
 */
function textBefore($pos: ResolvedPos): string {
  return $pos.parent.isTextblock
    ? $pos.parent.textBetween(0, $pos.parentOffset, "\n", leafText)
    : "\n";
}

function textAfter($pos: ResolvedPos): string {
  return $pos.parent.isTextblock
    ? $pos.parent.textBetween($pos.parentOffset, $pos.parent.content.size, "\n", leafText)
    : "\n";
}

/**
 * Inserts a dictated segment at the publish editor's selection, with the same
 * spacing rule as the textarea composers.
 *
 * TipTap leaves the cursor AFTER inserted content, so consecutive segments append.
 * The after side is read at the selection's END, since the insert replaces the
 * selection. Inserted as a text node, not a string: a string is parsed as HTML, so a
 * transcript containing "<b>" came out bold instead of as text.
 */
export function insertDictation(editor: Editor, text: string): void {
  const { $from, $to } = editor.state.selection;
  const value = dictationInsertionBetween(textBefore($from), textAfter($to), text);
  // Empty after trimming: an empty text node would throw.
  if (!value.trim()) {
    return;
  }
  editor.chain().focus().insertContent({ type: "text", text: value }).run();
}
