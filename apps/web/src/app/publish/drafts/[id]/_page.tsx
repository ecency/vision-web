"use client";

import "../../page.scss";

import {
  PublishActionBar,
  PublishEditor,
  PublishModeHeader,
  PublishValidatePost,
  PublishMultiTabWarning
} from "@/app/publish/_components";
import {
  useAutoSavePublishDraft,
  usePublishBeneficiaries,
  usePublishEditor,
  usePublishState
} from "@/app/publish/_hooks";
import { useApiDraftDetector } from "@/app/submit/_hooks";
import i18next from "i18next";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { hasMarkupTheEditorDrops } from "@/app/publish/_utils/dropped-markup";
import { withoutUploadLeftovers } from "@/app/publish/_utils/unuploaded-image";
import { hasHiddenLines } from "@/app/publish/_utils/hidden-lines";
import { normalizePollSnapshot } from "@/app/publish/_utils/poll";
import { PublishDroppedMarkupWarning } from "../../_components/publish-dropped-markup-warning";
import { PublishEditorHtmlWarning } from "../../_components/publish-editor-html-warning";
import { PublishSuccessState } from "../../_components/publish-success-state";
import { PublishDraftsNoDraft } from "./_components";
import { clearAutosavePointer } from "@/app/publish/_utils/autosave-pointer";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useLeaveDraftOnAccountSwitch } from "@/app/publish/_hooks/use-leave-draft-on-account-switch";

export default function PublishPage() {
  const params = useParams();
  const router = useRouter();
  const draftId = params?.id as string | undefined;
  const { username } = useActiveAccount();

  // Starts on "loading", not "edit". Rendering the editor before the draft
  // arrives let someone type into an empty composer that was about to be
  // overwritten by clearAll(), while autosave happily persisted that partial
  // state over the draft's real content. Gating each write in turn kept missing
  // a path; not offering an editable surface until there is something to edit
  // closes all of them at once.
  const [step, setStep] = useState<
    "loading" | "edit" | "validation" | "scheduled" | "published" | "no-draft"
  >("loading");
  const [publishedEntry, setPublishedEntry] = useState<{ title: string; author: string; permlink: string; category: string } | undefined>();
  const [showHtmlWarning, setShowHtmlWarning] = useState(false);
  const [showDroppedMarkup, setShowDroppedMarkup] = useState(false);

  const { editor, setEditorContent } = usePublishEditor(() => setShowHtmlWarning(true));
  const {
    setTitle,
    setContent,
    setTags,
    setLoadedDraftTags,
    setLocation,
    setReward,
    setBeneficiaries,
    setIsSupportSettled,
    loadMetaDescription,
    loadImages,
    setPoll,
    setDecentMemes,
    setAiTools,
    clearAll
  } = usePublishState();

  // Until this flips, publish state is the empty initial state rather than the
  // draft's content, and any write would store that emptiness over the draft.
  const [isDraftLoaded, setIsDraftLoaded] = useState(false);

  usePublishBeneficiaries(step === "edit" || step === "validation");

  const { isError: isDraftLoadError } = useApiDraftDetector(
    params?.id as string,
    (stored) => {
      const draft = { ...stored, body: withoutUploadLeftovers(stored.body) };
      clearAll();
      setTitle(draft.title);
      setContent(draft.body);
      setTags(draft.tags_arr);
      setLoadedDraftTags(draft.tags_arr ?? []);

      setEditorContent(draft.body);
      // An edit of a published post puts hidden lines back, a draft is stored as the editor has it.
      setShowDroppedMarkup(hasMarkupTheEditorDrops(draft.body) || hasHiddenLines(draft.body));
      setLocation(draft.meta?.location);
      setReward(draft.meta?.rewardType ?? "default");
      setBeneficiaries(draft.meta?.beneficiaries ?? []);
      // One its author removed before saving must not come back.
      setIsSupportSettled(true);
      loadMetaDescription(draft.meta?.description ?? "", draft.body);
      loadImages(draft.meta?.image ?? [], draft.body);
      setPoll(normalizePollSnapshot(draft.meta?.poll));
      setDecentMemes(draft.meta?.decentMemes ?? []);
      setAiTools(draft.meta?.ai_tools ?? {});
      setIsDraftLoaded(true);
      setStep("edit");
    },
    () => setStep("no-draft")
  );
  // A drafts request that failed outright would otherwise sit on the loader
  // forever, since the detector only reports a *missing* draft.
  useEffect(() => {
    if (isDraftLoadError && !isDraftLoaded) {
      setStep("no-draft");
    }
  }, [isDraftLoadError, isDraftLoaded]);

  // This draft belongs to the account that opened it. After an account switch the
  // next account starts a fresh post on /publish rather than editing, and
  // autosaving into, the previous account's draft. The layout keeps the composer
  // state across that navigation, so it is cleared first (#2105).
  useLeaveDraftOnAccountSwitch(() => {
    setStep("loading");
    clearAll();
    router.replace("/publish");
  }, isDraftLoaded);

  // autosave is keyed on step, so "loading" keeps it off until the draft lands.
  const { lastSaved, isActiveTab, isOutdated, keepThisVersion, flush } = useAutoSavePublishDraft(
    step,
    draftId
  );

  // The classic editor reloads this draft from the server, so anything typed
  // inside the 10s debounce or the 60s throttle window would be dropped on the
  // way out. Flush first, and stay put if that fails rather than navigating to
  // a copy that is knowingly behind - useSaveDraftApi surfaces the error.
  const backToClassic = useCallback(async () => {
    // Nothing has reached the editor yet, so there is nothing to carry over -
    // and flushing here would write the empty initial state over the draft's
    // stored content. The classic editor loads the draft itself anyway.
    if (isDraftLoaded) {
      try {
        await flush();
      } catch {
        return;
      }
    }

    router.push(`/draft/${params?.id}`);
  }, [flush, isDraftLoaded, params?.id, router]);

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
          <PublishModeHeader label={i18next.t("publish.draft-mode")} lastSaved={lastSaved} />
          <PublishActionBar
            onPublish={() => setStep("validation")}
            onBackToClassic={backToClassic}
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
          onSuccess={(step, entryInfo) => {
            // A resumed draft that is now published is no longer one to offer.
            if (username && draftId) clearAutosavePointer(username, draftId);
            setPublishedEntry(entryInfo);
            setStep(step);
          }}
        />
      )}
      {["scheduled", "published"].includes(step) && (
        <PublishSuccessState
          step={step as "published" | "scheduled"}
          setEditStep={() => setStep("edit")}
          entryInfo={publishedEntry}
        />
      )}
      {step === "loading" && (
        <div className="flex items-center justify-center p-8">
          <div className="text-gray-500">{i18next.t("publish.loading-editor")}</div>
        </div>
      )}
      {step === "no-draft" && <PublishDraftsNoDraft />}
      <PublishEditorHtmlWarning show={showHtmlWarning} setShow={setShowHtmlWarning} />
      <PublishDroppedMarkupWarning
        show={showDroppedMarkup}
        onHide={() => setShowDroppedMarkup(false)}
        classicHref={`/draft/${draftId}`}
      />
    </>
  );
}
