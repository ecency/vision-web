"use client";

import { EcencyConfigManager } from "@/config";
import { LoginRequired } from "@/features/shared";
import dynamic from "next/dynamic";

const PublishBeneficiariesDialog = dynamic(
  () => import("@/app/publish/_components/publish-beneficiaries-dialog").then((m) => ({
    default: m.PublishBeneficiariesDialog
  })),
  { ssr: false }
);

const PublishMetaInfoDialog = dynamic(
  () => import("@/app/publish/_components/publish-meta-info-dialog").then((m) => ({
    default: m.PublishMetaInfoDialog
  })),
  { ssr: false }
);

const PublishRewardsDialog = dynamic(
  () => import("@/app/publish/_components/publish-rewards-dialog").then((m) => ({
    default: m.PublishRewardsDialog
  })),
  { ssr: false }
);

const PublishScheduleDialog = dynamic(
  () => import("@/app/publish/_components/publish-schedule-dialog").then((m) => ({
    default: m.PublishScheduleDialog
  })),
  { ssr: false }
);

const PublishImportDialog = dynamic(
  () => import("@/app/publish/_components/publish-import-dialog").then((m) => ({
    default: m.PublishImportDialog
  })),
  { ssr: false }
);

const PostTemplatesDialog = dynamic(
  () => import("@/features/shared/post-templates").then((m) => ({
    default: m.PostTemplatesDialog
  })),
  { ssr: false }
);

const PublishAiToolsDialog = dynamic(
  () => import("@/app/publish/_components/publish-ai-tools-dialog").then((m) => ({
    default: m.PublishAiToolsDialog
  })),
  { ssr: false }
);
import { StyledTooltip } from "@/features/ui";
import { useSynchronizedLocalStorage } from "@/utils";
import { PREFIX } from "@/utils/local-storage";
import {
  UilClock,
  UilDocumentInfo,
  UilEllipsisV,
  UilFileBookmarkAlt,
  UilFileImport,
  UilMoneybag,
  UilQuestionCircle,
  UilRobot,
  UilTrash,
  UilUsersAlt
} from "@tooni/iconscout-unicons-react";
import { Button } from "@ui/button";
import { Dropdown, DropdownItemWithIcon, DropdownMenu, DropdownToggle } from "@ui/dropdown";
import i18next from "i18next";
import { usePathname, useRouter } from "next/navigation";
import { PropsWithChildren, useState } from "react";
import { useSaveTemplateApi } from "../_api";
import type { SaveDraftOptions } from "../_api/use-save-draft";
import {
  useApplyTemplate,
  useDefaultBeneficiary,
  usePublishState,
  useSupportEcencyBeneficiary
} from "../_hooks";
import { useOptionalUploadTracker } from "../_hooks/use-upload-tracker";
import { PublishActionBarCommunity } from "./publish-action-bar-community";
import { hasDraftableContent, hasPublishContent } from "../_utils/content";
import { hasUnuploadedImage } from "../_utils/unuploaded-image";
import { Spinner } from "@ui/spinner";
import type { ImportResult } from "./publish-import-dialog";

interface Props {
  onPublish: () => void;
  onBackToClassic: () => void;
  onImport?: (result: ImportResult) => void;
  setEditorContent?: (content: string | undefined) => void;
  draftId?: string;
  /**
   * The autosave engine's queued write. Deliberately not a `useSaveDraftApi` of
   * our own: a manual save racing an autosave could be overwritten by the older
   * response, and before the first autosave has returned an id both would take
   * the create path and leave two drafts behind.
   */
  saveDraft: (
    options?: SaveDraftOptions
  ) => Promise<{ draftId?: string; created: boolean }>;
  /**
   * Whether this tab holds the draft lock. Writes from a tab that does not are
   * refused by the queue before they reach useSaveDraftApi, so nothing would
   * surface the failure - the actions are disabled instead, alongside the
   * multi-tab warning already on screen.
   */
  isActiveTab?: boolean;
}

export function PublishActionBar({
  onPublish,
  children,
  onBackToClassic,
  onImport,
  setEditorContent,
  draftId,
  saveDraft,
  isActiveTab = true
}: PropsWithChildren<Props>) {
  const { schedule: scheduleDate, clearAll, title, content, aiTools } = usePublishState();
  const hasAiDisclosure = !!aiTools.media_generation || !!aiTools.writing_edit;

  const [showReward, setShowReward] = useState(false);
  const [showBeneficiaries, setShowBeneficiaries] = useState(false);
  const [showMetaInfo, setShowMetaInfo] = useState(false);
  const [showAiTools, setShowAiTools] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [templatesMode, setTemplatesMode] = useState<"list" | "save">("list");

  const pathname = usePathname();
  const router = useRouter();
  const isDraftRoute = !!pathname?.includes("drafts");

  useDefaultBeneficiary();
  useSupportEcencyBeneficiary();

  const hasEditorContent = hasDraftableContent(title, content);

  const [isDraftPending, setIsDraftPending] = useState(false);
  const { mutateAsync: saveTemplate, isPending: isTemplatePending } = useSaveTemplateApi();
  const applyTemplate = useApplyTemplate(setEditorContent);
  const uploadTracker = useOptionalUploadTracker();
  const [_, setShowGuide] = useSynchronizedLocalStorage(PREFIX + "_pub_onboarding_passed", true);

  const isUploading = !!uploadTracker?.hasPendingUploads || hasUnuploadedImage(content);

  // Images upload in the background (toolbar pick, drag and drop) and their
  // markdown only lands in the body once the upload resolves - continuing
  // before then would publish the post without them.
  const canContinue =
    !!title?.trim() && hasPublishContent(content) && !isUploading;

  return (
    <div className="container relative z-[11] justify-between gap-4 px-2 md:px-4 flex flex-col-reverse sm:flex-row sm:items-center max-w-[1024px] py-4 mx-auto publish-action-bar">
      {/* Left side of the bar is just the community selector. The mode label
          (New Content / Draft Editing / Post Editing) and the auto-saved time
          live in the PublishModeHeader rendered above the bar, so they are not
          duplicated here. */}
      <PublishActionBarCommunity />
      <div className="w-full sm:w-auto flex justify-end sm:justify-normal items-center gap-2 sm:gap-4">
        <LoginRequired promptOnAnon>
          <Button
            size="sm"
            appearance={scheduleDate ? "primary" : "success"}
            onClick={onPublish}
            disabled={!canContinue}
          >
            {i18next.t("g.continue")}
          </Button>
        </LoginRequired>
        {children}

        {isUploading && (
          <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
            <Spinner className="size-3" />
            <span>{i18next.t("publish.uploading-images", { defaultValue: "Uploading..." })}</span>
          </div>
        )}

        <LoginRequired promptOnAnon>
          {/* A draft only needs *something* worth keeping, not a title. Gating
              this on the title alone left anyone who writes body-first with a
              button that looked enabled (gray-link had no disabled styling) and
              did nothing. Autosave already persists title-less drafts, so the
              server side of this has always been fine.

              Pending uploads block it for the same reason they block Continue
              and Back to classic: the write captures the body as it stands, and
              an image's markdown only lands there once its upload resolves. The
              create path waits before *redirecting* but never re-saves, and the
              update path does not wait at all, so saving mid-upload stores a
              draft without the image and then navigates to that stale copy. */}
          <Button
            size="sm"
            disabled={
              isDraftPending ||
              !hasEditorContent ||
              !isActiveTab ||
              isUploading
            }
            appearance="gray-link"
            onClick={async () => {
              setIsDraftPending(true);
              try {
                // redirect is explicit because the queue defaults every write
                // to silent-and-stay-put for autosave's sake. Saving a *new*
                // post has always moved the writer into /publish/drafts/[id],
                // which is also what stops the composer leaving an orphan
                // draft behind.
                const { draftId: savedId, created } = await saveDraft({
                  showToast: true,
                  redirect: true
                });

                // useSaveDraftApi only redirects from its create branch. When
                // this save queued behind an autosave that had already created
                // the draft it takes the update path instead, so the redirect
                // never happens and the writer is left on /publish with an
                // orphan draft - exactly what the redirect exists to prevent.
                if (!created && savedId && !isDraftRoute) {
                  router.push(`/publish/drafts/${savedId}`);
                }
              } catch {
                // useSaveDraftApi surfaces the failure itself.
              } finally {
                setIsDraftPending(false);
              }
            }}
          >
            {isDraftRoute
              ? i18next.t("publish.update-draft")
              : i18next.t("publish.save-draft")}
          </Button>
        </LoginRequired>
        {onImport && (
          <StyledTooltip content={i18next.t("publish.import")}>
            <Button
              noPadding={true}
              appearance="gray-link"
              icon={<UilFileImport />}
              onClick={() => setShowImport(true)}
              aria-label={i18next.t("publish.import")}
            />
          </StyledTooltip>
        )}
        <StyledTooltip content={i18next.t("publish.get-help")}>
          <Button
            noPadding={true}
            appearance="gray-link"
            icon={<UilQuestionCircle />}
            onClick={() => setShowGuide(true)}
            aria-label={i18next.t("publish.get-help")}
          />
        </StyledTooltip>
        <Dropdown>
          <DropdownToggle>
            <Button noPadding={true} icon={<UilEllipsisV />} appearance="gray-link" aria-label={i18next.t("g.menu", { defaultValue: "Menu" })} aria-haspopup="menu" />
          </DropdownToggle>
          <DropdownMenu align="right">
            <DropdownItemWithIcon
              onClick={() => setShowReward(true)}
              icon={<UilMoneybag />}
              label={i18next.t("publish.reward-settings")}
            />
            <DropdownItemWithIcon
              onClick={() => setShowBeneficiaries(true)}
              icon={<UilUsersAlt />}
              label={i18next.t("publish.beneficiaries")}
            />
            <DropdownItemWithIcon
              onClick={() => setShowMetaInfo(true)}
              icon={<UilDocumentInfo />}
              label={i18next.t("publish.meta-information")}
            />
            <DropdownItemWithIcon
              selected={hasAiDisclosure}
              onClick={() => setShowAiTools(true)}
              icon={<UilRobot />}
              label={i18next.t("ai-usage.menu")}
            />
            <EcencyConfigManager.Conditional
              condition={({ visionFeatures }) => visionFeatures.postTemplates.enabled}
            >
              <LoginRequired>
                <DropdownItemWithIcon
                  onClick={() => {
                    setTemplatesMode("list");
                    setShowTemplates(true);
                  }}
                  icon={<UilFileBookmarkAlt />}
                  label={i18next.t("post-templates.title")}
                />
              </LoginRequired>
              <LoginRequired>
                <DropdownItemWithIcon
                  onClick={() => {
                    setTemplatesMode("save");
                    setShowTemplates(true);
                  }}
                  icon={<UilFileBookmarkAlt />}
                  label={i18next.t("post-templates.save-current")}
                />
              </LoginRequired>
            </EcencyConfigManager.Conditional>
            <div className="border-b border-[--border-color] h-[1px] w-full" />
            <DropdownItemWithIcon
              selected={!!scheduleDate}
              onClick={() => setSchedule(true)}
              icon={<UilClock />}
              label={i18next.t("publish.schedule")}
            />
            {!isDraftRoute && (
              <>
                <div className="border-b border-[--border-color] h-[1px] w-full" />
                <DropdownItemWithIcon
                  onClick={clearAll}
                  icon={<UilTrash />}
                  label={i18next.t("publish.clear")}
                />
              </>
            )}
            <div className="border-b border-[--border-color] h-[1px] w-full" />
            {/* Gated on pending uploads for the same reason Continue is: an
                image's markdown only lands in the body once its upload
                resolves, so leaving now would hand the classic editor a post
                without it and unmount the composer tracking the upload. */}
            <DropdownItemWithIcon
              label={i18next.t("publish.back-to-old")}
              disabled={isUploading || !isActiveTab}
              onClick={onBackToClassic}
            />
          </DropdownMenu>
        </Dropdown>
      </div>

      <PublishRewardsDialog show={showReward} setShow={setShowReward} />
      <PublishBeneficiariesDialog show={showBeneficiaries} setShow={setShowBeneficiaries} />
      <PublishMetaInfoDialog show={showMetaInfo} setShow={setShowMetaInfo} />
      <PublishAiToolsDialog show={showAiTools} setShow={setShowAiTools} />
      <PublishScheduleDialog show={schedule} setShow={setSchedule} />
      {onImport && (
        <PublishImportDialog show={showImport} setShow={setShowImport} onImport={onImport} />
      )}
      <EcencyConfigManager.Conditional
        condition={({ visionFeatures }) => visionFeatures.postTemplates.enabled}
      >
        <PostTemplatesDialog
          show={showTemplates}
          setShow={setShowTemplates}
          onApply={applyTemplate}
          onSaveCurrent={(name) => saveTemplate({ name })}
          isSaving={isTemplatePending}
          confirmApply={hasEditorContent}
          initialMode={templatesMode}
          canSaveCurrent={hasEditorContent}
        />
      </EcencyConfigManager.Conditional>
    </div>
  );
}
