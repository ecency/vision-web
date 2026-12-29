"use client";

import { PublishEditor, PublishModeHeader } from "@/app/publish/_components";
import { usePublishEditor, usePublishState } from "@/app/publish/_hooks";
import { useEntryDetector } from "@/app/submit/_hooks";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { Entry } from "@/entities";
import { metaStringList } from "@/utils";
import i18next from "i18next";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { normalizePollSnapshot } from "@/app/publish/_utils/poll";
import { PollWidget, useEntryPollExtractor } from "@/features/polls";
import {
  PublishEntryActionBar,
  PublishEntryLoadingPost,
  PublishEntryNoPost,
  PublishEntrySuccessState,
  PublishEntryValidateEdit
} from "./_components";
import { PublishDroppedMarkupWarning } from "@/app/publish/_components/publish-dropped-markup-warning";
import { PublishEditorHtmlWarning } from "@/app/publish/_components/publish-editor-html-warning";
import { hasMarkupTheEditorDrops } from "@/app/publish/_utils/dropped-markup";
import { withoutUploadLeftovers } from "@/app/publish/_utils/unuploaded-image";

export default function Publish() {
  const params = useParams();
  const { activeUser } = useActiveAccount();

  const [step, setStep] = useState<"loading" | "edit" | "no-post" | "validation" | "updated">(
    "loading"
  );
  const [entry, setEnrty] = useState<Entry>();
  const [showHtmlWarning, setShowHtmlWarning] = useState(false);
  const [showDroppedMarkup, setShowDroppedMarkup] = useState(false);

  const { editor, setEditorContent } = usePublishEditor(() => setShowHtmlWarning(true));

  const {
    setTitle,
    setContent,
    setTags,
    loadMetaDescription,
    setLocation,
    loadImages,
    clearAll
  } = usePublishState();

  const entryPoll = useEntryPollExtractor(entry);

  const publishedPoll = useMemo(() => normalizePollSnapshot(entryPoll), [entryPoll]);

  useEntryDetector(
    (params?.author as string).replace(/%40/g, ""),
    params?.permlink as string,
    async (entry) => {
      if (entry) {
        clearAll();
        setEnrty(entry);
        setStep("edit");
        setTitle(entry.title);
        setTags(Array.from(new Set(metaStringList(entry.json_metadata?.tags))));
        const body = withoutUploadLeftovers(entry.body);
        setContent(body); // todo
        // A published post carries its own generated summary, so hand the body over with it:
        // a description that is that summary keeps following the body as the author edits.
        loadMetaDescription(entry.json_metadata?.description ?? "", entry.body);
        // Read through metaStringList: a bare-string `image` indexes to its first
        // CHARACTER, and spreads into one entry per character.
        loadImages(metaStringList(entry.json_metadata?.image), entry.body);
        entry?.json_metadata?.location && setLocation(entry?.json_metadata?.location);

        setEditorContent(body);
        setShowDroppedMarkup(hasMarkupTheEditorDrops(entry.body));
      } else {
        clearAll();
        setStep("no-post");
      }
    }
  );

  // An edit is broadcast under the signed-in name, so only the author gets the
  // editor, also after the account is switched here.
  const isSomeoneElses = !!entry && entry.author !== activeUser?.username;
  if (isSomeoneElses && (step === "edit" || step === "validation")) {
    return <PublishEntryNoPost hint={i18next.t("publish.edit-other-author")} />;
  }

  return (
    <>
      {step === "edit" && (
        <>
          <PublishModeHeader label={i18next.t("publish.edit-mode")} />
          <PublishEntryActionBar entry={entry} onEdit={() => setStep("validation")} />
          <PublishEditor editor={editor} allowToUploadVideo={false} allowPollAndPlace={false} />
          {publishedPoll && (
            <div className="publish-page max-w-[1024px] mx-auto px-2 py-4">
              <PollWidget poll={publishedPoll} isReadOnly={true} entry={entry} />
            </div>
          )}
        </>
      )}
      {step === "validation" && (
        <PublishEntryValidateEdit
          entry={entry}
          onClose={() => setStep("edit")}
          onSuccess={(step) => setStep(step)}
        />
      )}
      {step === "no-post" && <PublishEntryNoPost />}
      {step === "loading" && <PublishEntryLoadingPost />}
      {step === "updated" && <PublishEntrySuccessState entry={entry} />}
      <PublishEditorHtmlWarning show={showHtmlWarning} setShow={setShowHtmlWarning} />
      {entry && (
        <PublishDroppedMarkupWarning
          show={showDroppedMarkup}
          onHide={() => setShowDroppedMarkup(false)}
          classicHref={`/@${entry.author}/${entry.permlink}/edit-classic`}
        />
      )}
    </>
  );
}
