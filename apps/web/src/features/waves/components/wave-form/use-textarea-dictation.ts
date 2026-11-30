import { RefObject, useCallback } from "react";
import { flushSync } from "react-dom";
import { spliceDictation } from "@/app/publish/_hooks/dictation-separator";

/**
 * Inserts a dictated segment into a controlled textarea at its caret.
 *
 * Never focuses the textarea: it sits under the still-open dictation dialog, so
 * keystrokes meant for the dialog would land in the composer. The live DOM value
 * is read rather than `text`, which can be a render behind when a transcript
 * arrives. The caret is put after the segment so the next one appends.
 */
export function useTextareaDictation(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  text: string | undefined,
  setText: (v: string) => void
) {
  return useCallback(
    (transcript: string) => {
      const input = textareaRef.current;
      const current = input?.value ?? text ?? "";
      const next = spliceDictation(current, input?.selectionEnd ?? current.length, transcript);
      // flushSync: the dialog calls this after an await, outside any React event,
      // so the update would render later. A caret set before that commit is
      // clamped to the old value, and the commit then moves it to the end, so the
      // next segment landed after the text instead of after this one.
      flushSync(() => setText(next.value));
      input?.setSelectionRange(next.caret, next.caret);
    },
    [textareaRef, text, setText]
  );
}
