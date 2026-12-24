"use client";

import {
  PublishActionBar,
  PublishModeHeader,
  PublishValidatePost,
  PublishMultiTabWarning,
  PublishResumeDraftBar
} from "@/app/publish/_components";
import {
  useBackToClassic,
  useOpenAutosavedDraft,
  usePublishAutosave,
  usePublishBeneficiaries,
  usePublishEditor,
  usePublishHandoff,
  usePublishState,
  useResumeAutosavedDraft
} from "@/app/publish/_hooks";
import { hasDraftableContent } from "@/app/publish/_utils/content";
import type { ImportResult } from "@/app/publish/_components/publish-import-dialog";
import { isCommunity } from "@/utils";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import i18next from "i18next";
import { PublishEditorHtmlWarning } from "./_components/publish-editor-html-warning";
import { PublishSuccessState } from "./_components/publish-success-state";
import dynamic from "next/dynamic";
import { ModalConfirm } from "@ui/modal-confirm";

function EditorLoadingFallback() {
  return (
    <div className="flex items-center justify-center p-8">
      <div className="text-gray-500">{i18next.t("publish.loading-editor")}</div>
    </div>
  );
}

const PublishEditor = dynamic(
  () => import("@/app/publish/_components/publish-editor").then((m) => ({ default: m.PublishEditor })),
  {
    ssr: false,
    loading: EditorLoadingFallback
  }
);

export default function Publish() {
  const [step, setStep] = useState<"edit" | "validation" | "scheduled" | "published">("edit");
  const [publishedEntry, setPublishedEntry] = useState<{ title: string; author: string; permlink: string; category: string } | undefined>();
  const [firstPublish, setFirstPublish] = useState(false);
  const [showHtmlWarning, setShowHtmlWarning] = useState(false);

  const { editor, setEditorContent } = usePublishEditor(() => setShowHtmlWarning(true));
  const searchParams = useSearchParams();
  const { title, content, tags, setTags, setTitle, setContent, setSelectedThumbnail } =
    usePublishState();

  usePublishBeneficiaries(step === "edit" || step === "validation");

  const handleImport = useCallback(
    (result: ImportResult) => {
      setTitle(result.title);
      setContent(result.content);
      setEditorContent(result.content);
      setSelectedThumbnail(result.thumbnail || "");
      setTags(result.tags ?? []);
    },
    [setTitle, setContent, setEditorContent, setSelectedThumbnail, setTags]
  );
  const appliedCommunityRef = useRef<string | null>(null);

  // A wave or deck thread that outgrew its character limit, or a Raidstead
  // raid report, stages its content here and opens this page. setContent alone is not enough: the editor
  // prefills itself from publish state only if it initialises after this runs,
  // so seed both and let whichever lands second win with the same value.
  usePublishHandoff(
    useCallback(
      (body: string, title?: string, tags?: string[]) => {
        setContent(body);
        setEditorContent(body);
        if (title) setTitle(title);
        if (tags?.length) {
          setTags(tags);
          // a community among them already leads: the ?com= effect below runs in
          // the same commit with the tags before these, and must not replace them
          if (isCommunity(tags[0])) appliedCommunityRef.current = tags[0].toLowerCase();
        }
      },
      [setContent, setEditorContent, setTitle, setTags]
    )
  );

  const { isActiveTab, isOutdated, keepThisVersion, lastSaved, draftId, flush, forgetPointer } =
    usePublishAutosave();
  const { backToClassic, conflict, confirmHandOver, cancelHandOver } = useBackToClassic();
  const { openDraft, isOpening } = useOpenAutosavedDraft({ draftId, flush });
  // A previous visit's autosaved draft, offered only while this composer is
  // empty, so content handed in by a wave, deck or raid report never gets it.
  const resumable = useResumeAutosavedDraft({
    composerEmpty: !hasDraftableContent(title, content),
    draftId
  });

  useEffect(() => {
    const communityParam = searchParams?.get("com");

    if (!communityParam || !isCommunity(communityParam)) {
      appliedCommunityRef.current = null;
      return;
    }

    const normalizedCommunity = communityParam.toLowerCase();

    if (appliedCommunityRef.current === normalizedCommunity) {
      return;
    }

    if (tags?.[0]?.toLowerCase() === normalizedCommunity) {
      appliedCommunityRef.current = normalizedCommunity;
      return;
    }

    const remainingTags = (tags ?? [])
      .filter((tag) => tag.toLowerCase() !== normalizedCommunity)
      .filter((tag) => !isCommunity(tag));

    setTags([normalizedCommunity, ...remainingTags]);
    appliedCommunityRef.current = normalizedCommunity;
  }, [searchParams, setTags, tags]);

  return (
    <>
      <PublishMultiTabWarning
        isActiveTab={isActiveTab}
        isOutdated={isOutdated}
        draftId={draftId}
        onKeepThisVersion={keepThisVersion}
      />
      {step === "edit" && (
        <>
          {/* Guard on draftId so the auto-saved time only shows once a draft
              actually exists on the server, matching the prior action-bar logic
              (`lastSaved && draftId`). */}
          <PublishModeHeader
            label={i18next.t("publish.new-content")}
            lastSaved={draftId ? lastSaved : null}
            onOpenDraft={draftId && isActiveTab ? openDraft : undefined}
            isOpeningDraft={isOpening}
          />
          {resumable.prompt && (
            <PublishResumeDraftBar
              savedAt={resumable.prompt.savedAt}
              onResume={resumable.resume}
              onDismiss={resumable.dismiss}
            />
          )}
          <PublishActionBar
            onPublish={() => setStep("validation")}
            onBackToClassic={backToClassic}
            onImport={handleImport}
            setEditorContent={setEditorContent}
            draftId={draftId}
            saveDraft={flush}
            isActiveTab={isActiveTab}
          />
          <PublishEditor editor={editor} />
        </>
      )}
      {step === "validation" && (
        <PublishValidatePost
          onClose={() => setStep("edit")}
          onSuccess={(step, entryInfo, wasFirst) => {
            // The post is out, so its draft is no longer one to come back to.
            forgetPointer();
            setPublishedEntry(entryInfo);
            setFirstPublish(Boolean(wasFirst));
            setStep(step);
          }}
        />
      )}
      {["scheduled", "published"].includes(step) && (
        <PublishSuccessState
          step={step as "published" | "scheduled"}
          setEditStep={() => setStep("edit")}
          entryInfo={publishedEntry}
          firstPublish={firstPublish}
        />
      )}

      {/* The classic editor's local draft is the only copy of an unsaved post
          over there, so replacing it needs consent rather than a silent write. */}
      {conflict && (
        <ModalConfirm
          titleText={i18next.t("publish.classic-handoff-conflict-title")}
          descriptionText={i18next.t("publish.classic-handoff-conflict-description")}
          okText={i18next.t("publish.classic-handoff-conflict-ok")}
          okVariant="danger"
          onConfirm={confirmHandOver}
          onCancel={cancelHandOver}
        />
      )}

      <PublishEditorHtmlWarning show={showHtmlWarning} setShow={setShowHtmlWarning} />
    </>
  );
}
