"use client";

import dynamic from "next/dynamic";

// The dictation dialog for every composer (publish editor, markdown comment and
// /submit toolbar, wave composer). Loaded on first open, so a composer that is
// never dictated into does not ship the recorder.
export const LazyDictationDialog = dynamic(
  () =>
    import("./publish-editor-dictation-dialog").then((m) => ({
      default: m.PublishEditorDictationDialog
    })),
  { ssr: false }
);
