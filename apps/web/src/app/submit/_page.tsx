"use client";

import {
  enforceThreeSpeakBeneficiary,
  hasThreeSpeakEmbed,
  THREESPEAK_ACCOUNT
} from "@/api/threespeak-embed";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useDraftStorage } from "@/core/hooks/use-draft-storage";
import { cssUrl } from "@/utils/css-url";

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PostBase } from "./_types";
import {
  forgetStoredNewPost,
  NEW_POST_KEYS,
  SubmitBodyProvider,
  useAdvancedManager,
  useApiDraftDetector,
  useCommunityDetector,
  useEntryDetector,
  useEntryTypeDetection,
  useLocalDraftManager,
  useSubmitBody
} from "./_hooks";
import { takeTypedAfterSave, useTypedAfterSave } from "./_hooks/use-typed-after-save";
import { postBodySummary, proxifyImageSrc } from "@ecency/render-helper";
import { usableDescription } from "@/app/publish/_utils/content";
import { hasUnuploadedImage, withoutUploadLeftovers } from "@/app/publish/_utils/unuploaded-image";
import { descriptionToEdit } from "@/app/submit/_utils/description";
import { draftTagList, normalizeTagList, validateTags } from "@/app/submit/_utils/tags";
import usePrevious from "react-use/lib/usePrevious";
import dayjs from "@/utils/dayjs";
import isEqual from "react-fast-compare";
import { handleShortcuts } from "./_functions";
import {
  BeneficiaryEditorDialog,
  CommunitySelector,
  EditorActions,
  EditorPanelActions,
  PostSchedulerDialog,
  SubmitPreviewContent,
  TagSelector,
  WordCount
} from "@/app/submit/_components";
import "./_index.scss";
import { Button } from "@ui/button";
import { FormControl } from "@ui/input";
import { PollsContext, PollsManager } from "@/app/submit/_hooks/polls-manager";
import { FullHeight } from "@/features/ui";
import { AvailableCredits } from "@/features/shared/available-credits";
import { EditorToolbar, toolbarEventListener } from "@/features/shared/editor-toolbar";
import { error, Feedback } from "@/features/shared/feedback";
import { Navbar } from "@/features/shared/navbar";
import { Theme } from "@/features/shared/theme";
import i18next from "i18next";
import {
  chosenCover,
  extractMetaData,
  imagesAfterEdit,
  isCommunity,
  metaPictures,
  metaStringList
} from "@/utils";
import { Draft, Entry, RewardType } from "@/entities";
import { TextareaAutocomplete } from "@/features/shared/textarea-autocomplete";
import { useEntryPollExtractor } from "@/features/polls";
import { pollProblem } from "@/features/polls/poll-problem";
import {
  fitsBeneficiaryLimits,
  useSupportEcencyBeneficiaryInjection
} from "@/features/support-ecency";
import { useRouter } from "next/navigation";
import { EcencyConfigManager } from "@/config";
import { SUBMIT_DESCRIPTION_MAX_LENGTH, SUBMIT_TITLE_MAX_LENGTH } from "@/app/submit/_consts";
import { checkSvg } from "@ui/svg";

interface Props {
  path: string;
  username?: string;
  permlink?: string;
  draftId?: string;
  searchParams?: Record<string, string | undefined>;
}

function Submit({ path, draftId, username, permlink, searchParams }: Props) {
  const postBodyRef = useRef<HTMLDivElement | null>(null);
  const { setActivePoll, activePoll, clearActivePoll } = useContext(PollsContext);
  const { body, setBody } = useSubmitBody();

  const router = useRouter();
  const { activeUser } = useActiveAccount();
  const previousActiveUser = usePrevious(activeUser);

  // The box keeps what was put in it; the limit is applied here and where it is sent. Writing
  // the cut text back made the box differ from what a script or extension holds, and the two
  // rewrote it in a loop (`maxLength` stops typing and paste, not a script).
  const [typedTitle, setTitle] = useState("");
  const title = typedTitle.slice(0, SUBMIT_TITLE_MAX_LENGTH);
  const [tags, setTags] = useState<string[]>([]);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [selectedThumbnail, setSelectedThumbnail] = useState<string>();
  // Thumbnails extracted from uploaded 3Speak videos. Held separately because they are not
  // present in the body, so the body driven recompute below cannot rediscover them. Keyed by
  // the embed they belong to, so removing the video also removes its thumbnail.
  const [videoThumbnails, setVideoThumbnails] = useState<{ embedUrl: string; thumbUrl: string }[]>(
    []
  );
  const [preview, setPreview] = useState<PostBase>({
    title: "",
    tags: [],
    body: "",
    description: ""
  });
  const [drafts, setDrafts] = useState(false);

  // Misc
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [editingDraft, setEditingDraft] = useState<Draft | null>(null);
  // The tags a draft had when it was opened, which publish lets through as they are.
  // Kept apart from editingDraft, which a first Save draft replaces with the new draft.
  const [loadedDraftTags, setLoadedDraftTags] = useState<string[]>([]);

  const postPoll = useEntryPollExtractor(editingEntry);

  const applyTitle = useCallback(
    (value: string) => {
      setTitle(value);
    },
    [setTitle]
  );

  const sanitizeTags = useCallback(normalizeTagList, []);

  const applyTags = useCallback(
    (nextTags: string[]) => {
      setTags(sanitizeTags(nextTags));
    },
    [sanitizeTags, setTags]
  );

  const { setLocalDraft, isNewPostRoute } = useLocalDraftManager(
    path,
    username,
    permlink,
    draftId,
    (title, tags, body, description) => {
      applyTitle(title);
      applyTags(tags);
      setBody(body);
      setDescription(description ?? "");
    }
  );

  // Derived, never stored. This used to be state written from an effect keyed
  // on `body` alone, plus a setTimeout(100) once an API draft had loaded, so a
  // post carrying a title but no body yet still reported "empty" and
  // EditorActions rendered "Load draft" where the Save draft button belongs.
  // Only the new-post route has a draft that can be empty; on /draft/[id] the
  // content arrives asynchronously and must not read as empty in the meantime.
  const isDraftEmpty = useMemo(
    () => isNewPostRoute && !(title.length || tags.length || body.length),
    [isNewPostRoute, title, tags, body]
  );

  const {
    advanced,
    setAdvanced,
    reward,
    setReward,
    description,
    setDescription: setAdvancedDescription,
    reblogSwitch,
    setReblogSwitch,
    beneficiaries,
    setBeneficiaries,
    schedule,
    setSchedule,
    clearAdvanced,
    getHasAdvanced
  } = useAdvancedManager(isNewPostRoute);

  // The in-progress post survives reloads (title/body via the local draft,
  // beneficiaries via the persisted advanced state), so "the ecency row was
  // already injected/removed for this post" must survive them too.
  const [supportEcencySettled, setSupportEcencySettled] = useDraftStorage(
    isNewPostRoute,
    NEW_POST_KEYS.supportEcencySettled,
    false
  );

  // Inject the stored "Support Ecency" beneficiary preference into new posts
  // only. The route is known synchronously, so the injection stays off during the
  // whole async window while an edited entry or a draft still loads. A draft keeps
  // the beneficiaries it was saved with: injecting there would bring back a row
  // the author removed before saving. Same dedup / Hive-limit / no-re-add rules as the publish
  // editor; flows into publish and scheduled posts alike.
  useSupportEcencyBeneficiaryInjection(beneficiaries, setBeneficiaries, {
    enabled: isNewPostRoute && editingEntry === null,
    settled: supportEcencySettled ?? false,
    setSettled: setSupportEcencySettled
  });

  const setDescription = useCallback(
    (value: string) => {
      setAdvancedDescription(value.slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH));
    },
    [setAdvancedDescription]
  );

  useCommunityDetector((community) => setTags((prev) => sanitizeTags([...prev, community])));

  useEntryDetector(username, permlink, (entry) => {
    if (entry) {
      applyTitle(entry.title);
      applyTags(Array.from(new Set(metaStringList(entry.json_metadata?.tags))));
      setBody(withoutUploadLeftovers(entry.body));
      // A description that is the post's own summary follows the body while it is rewritten,
      // the way the composer treats one: left empty here, the publish path summarises the body
      // being saved. Anything the author wrote is kept. The old fallback read the body from
      // state, which still held whatever was in the editor before this post loaded.
      setDescription(descriptionToEdit(entry.json_metadata?.description, entry.body));
      const [firstImage] = metaPictures(entry.json_metadata?.image);
      firstImage && setSelectedThumbnail(firstImage);
      setEditingEntry(entry);
    } else {
      error(i18next.t("publish.no-post-title"));
      setEditingEntry(null);
    }
  });

  const { isError: isDraftLoadError, isLoading: isDraftLoading } = useApiDraftDetector(
    draftId,
    (stored) => {
      const draft = takeTypedAfterSave(stored);
      applyTitle(draft.title);
      applyTags(draftTagList(draft.tags));
      setLoadedDraftTags(draftTagList(draft.tags));
      setBody(draft.body);
      setEditingDraft(draft);
      setBeneficiaries(draft.meta?.beneficiaries ?? []);
      setReward(draft.meta?.rewardType ?? "default");
      setSelectedThumbnail(metaPictures(draft.meta?.image)[0]);
      setDescription(descriptionToEdit(draft.meta?.description, draft.body));
    },
    () => {
      error(i18next.t("publish.no-draft-title"));
      clear();
      router.replace("/submit");
    }
  );
  useEffect(() => {
    if (isDraftLoadError) {
      error(i18next.t("g.list-load-failed"));
    }
  }, [isDraftLoadError]);
  // It replaces what stands in the fields.
  const isDraftOnItsWay = !!draftId && !editingDraft && isDraftLoading;

  useEffect(() => {
    if (postPoll) {
      setActivePoll(postPoll);
    }
  }, [postPoll]);

  useEffect(() => {
    if (postBodyRef.current) {
      postBodyRef.current.addEventListener("paste", (event) =>
        toolbarEventListener(event, "paste")
      );
      postBodyRef.current.addEventListener("dragover", (event) =>
        toolbarEventListener(event, "dragover")
      );
      postBodyRef.current.addEventListener("drop", (event) => toolbarEventListener(event, "drop"));
    }
  }, [postBodyRef]);

  useEffect(() => {
    if (activeUser?.username !== previousActiveUser?.username && activeUser && previousActiveUser) {
      // delete active user from beneficiaries list
      setBeneficiaries(beneficiaries.filter((x) => x.account !== activeUser.username));
    }
  }, [activeUser, beneficiaries, previousActiveUser, setBeneficiaries]);

  // The local draft is the unsaved *new* post. Gating this on `editingEntry`
  // alone still let the draft route through (a draft is not an entry), so
  // opening /draft/[id] overwrote whatever the user had in progress on /submit
  // with the saved draft's content, keystroke by keystroke. A new post that was
  // just saved is a draft, too, until its page is there.
  const isUnsavedNewPost = isNewPostRoute && editingEntry === null && !editingDraft;
  useEffect(() => {
    if (isUnsavedNewPost) {
      setLocalDraft({ tags, title, body, description });
    }
  }, [tags, title, body, setLocalDraft, description, isUnsavedNewPost]);

  useEffect(() => {
    // Debounced so the preview renderer does not run on every keystroke. The
    // handle has to live in the effect: it used to be a plain `let` in the
    // component body, which is a fresh binding on each render, so the
    // clearTimeout never had anything to cancel and every render leaked a
    // timer that still fired setPreview - including after unmount.
    const timer = setTimeout(() => {
      setPreview({ title, tags, body, description });
    }, 50);

    return () => clearTimeout(timer);
  }, [title, body, tags, description]);

  useEffect(() => {
    // Whenever body changed then need to re-validate thumbnails
    const extracted = editingEntry
      ? [
          // It stays also when its picture leaves the text, as in the composer.
          chosenCover(editingEntry.json_metadata, editingEntry.body) ?? [],
          imagesAfterEdit(editingEntry.json_metadata, editingEntry.body, body)
        ].flat()
      : extractMetaData(body).thumbnails;

    // Drop the thumbnail of any video that is no longer embedded in the body. The embed is
    // inserted on its own line, so match it as a whole token: a substring test would keep a
    // removed video alive whenever its url is a prefix of the one that replaced it.
    const bodyTokens = new Set(body.split(/\s+/));
    const activeVideoThumbnails = videoThumbnails
      .filter(({ embedUrl }) => bodyTokens.has(embedUrl))
      .map(({ thumbUrl }) => thumbUrl);

    // A restored draft loses the in-memory list above, and its video thumbnail cannot be
    // recovered by parsing the body, so bring it back from the saved metadata for as long
    // as the video it belongs to is still embedded.
    const restoredVideoThumbnails = hasThreeSpeakEmbed(body)
      ? (editingDraft?.meta?.image ?? [])
      : [];

    const mergedThumbnails = Array.from(
      new Set([...(extracted ?? []), ...activeVideoThumbnails, ...restoredVideoThumbnails])
    );
    setThumbnails(mergedThumbnails);

    // In case of thumbnail isn't part of the thumbnails then should be reset to first one
    if (!selectedThumbnail || !mergedThumbnails.includes(selectedThumbnail)) {
      setSelectedThumbnail(mergedThumbnails[0]);
    }
  }, [body, selectedThumbnail, videoThumbnails, editingDraft, editingEntry]);

  useEffect(() => {
    if (searchParams && typeof searchParams?.cat === "string" && searchParams.cat.length > 0) {
      setTags((value) => sanitizeTags(Array.from(new Set(value).add(searchParams.cat!))));
    }
  }, [searchParams, sanitizeTags]);

  const clear = () => {
    setTitle("");
    setTags([]);
    setLoadedDraftTags([]);
    setBody("");

    // clear advanced
    setAdvanced(false);
    setReward("default");
    setBeneficiaries([]);
    setSchedule(null);
    setReblogSwitch(false);
    setDescription("");

    clearAdvanced();
    // The next post is a fresh session for the Support Ecency injection.
    setSupportEcencySettled(false);
    setSelectedThumbnail(undefined);
    setThumbnails([]);
    setVideoThumbnails([]);
    clearActivePoll();
  };

  // The post lives in the draft from here on, and the page moves to it. Left behind,
  // its text and settings would come back as the next new post.
  const moveToDraft = useTypedAfterSave({
    title,
    body,
    tags: tags.join(" "),
    description: description ?? ""
  });
  const draftCreated = (draft: Draft) => {
    setEditingDraft(draft);
    moveToDraft(draft);
    forgetStoredNewPost();
  };

  const tagsChanged = (nextTags: string[]): void => {
    const sanitizedTags = sanitizeTags(nextTags);

    if (isEqual(tags, sanitizedTags)) {
      // tag selector calls onchange event 2 times on each change.
      // one for add event one for sort event.
      // important to check if tags really changed.
      return;
    }

    setTags(sanitizedTags);

    // Toggle off reblog switch if it is true and the first tag is not community tag.
    if (reblogSwitch) {
      const isCommunityTag = sanitizedTags?.length > 0 && isCommunity(sanitizedTags[0]);

      if (!isCommunityTag) {
        setReblogSwitch(false);
      }
    }
  };

  const focusInput = (parentSelector: string): void => {
    const el = document.querySelector(`${parentSelector} .form-control`) as HTMLInputElement;
    if (el) {
      el.focus();
    }
  };

  // Saving a draft is not publishing one. Routing Save draft through the full
  // publish gate below meant a draft was rejected until it had a title *and*
  // tags *and* a body, which is exactly the half-written post drafts exist to
  // hold. Matches the publish composer, which saves on any content at all.
  const validateDraft = useCallback(() => {
    if (title.trim() === "" && body.trim() === "") {
      focusInput(".title-input");
      error(i18next.t("submit.empty-draft-alert"));
      return false;
    }

    if (hasUnuploadedImage(body)) {
      error(i18next.t("publish.image-not-uploaded"));
      return false;
    }

    if (tags.length > 10) {
      error(i18next.t("tag-selector.error-max", { n: 10 }));
      return false;
    }

    return true;
  }, [title, body, tags]);

  // With the share a video takes: it is added when the post is sent.
  const listedBeneficiaries = enforceThreeSpeakBeneficiary(beneficiaries, body);

  const validate = () => {
    if (title.trim() === "") {
      focusInput(".title-input");
      error(i18next.t("submit.empty-title-alert"));
      return false;
    }

    if (tags?.length === 0) {
      focusInput(".tag-input");
      error(i18next.t("submit.empty-tags-alert"));
      return false;
    }

    if (body.trim() === "") {
      focusInput(".body-input");
      error(i18next.t("submit.empty-body-alert"));
      return false;
    }

    if (hasUnuploadedImage(body)) {
      error(i18next.t("publish.image-not-uploaded"));
      return false;
    }

    if (tags.length > 10) {
      error(i18next.t("tag-selector.error-max", { n: 10 }));
      return false;
    }

    const tagWarning = validateTags(tags, { editingEntry, draftTags: loadedDraftTags });
    if (tagWarning) {
      focusInput(".tag-input");
      error(i18next.t(tagWarning));
      return false;
    }

    if (!editingEntry) {
      const pollWarning = pollProblem(activePoll, schedule);
      if (pollWarning) {
        error(i18next.t(pollWarning));
        return false;
      }

      if (!fitsBeneficiaryLimits(listedBeneficiaries)) {
        error(i18next.t("beneficiary-editor.over-limits"));
        return false;
      }
    }

    return true;
  };

  return (
    <>
      <FullHeight />
      <Theme />
      <Feedback />
      <Navbar />

      {/* The page is as high as the screen: below it there is no room for the bar of a phone. */}
      <div className="app-content submit-page pb-24 md:pb-0">
        <div className="editor-panel">
          {editingEntry === null && activeUser && (
            <div className="community-input whitespace-nowrap">
              <CommunitySelector
                tags={tags}
                onSelect={(prev, next) => {
                  const newTags = [...[next ? next : ""], ...tags.filter((x) => x !== prev)].filter(
                    (x) => x
                  );

                  tagsChanged(newTags);
                }}
              />
            </div>
          )}
          <EditorToolbar
            comment={false}
            existingPoll={activePoll}
            onVideoUploaded={
              editingEntry || hasThreeSpeakEmbed(body)
                ? undefined
                : (embedUrl, thumbnailUrl) => {
                    setBody(`${body}\n${embedUrl}`);
                    if (thumbnailUrl) {
                      setVideoThumbnails((prev) =>
                        prev.some((v) => v.embedUrl === embedUrl)
                          ? prev
                          : [...prev, { embedUrl, thumbUrl: thumbnailUrl }]
                      );
                    }
                  }
            }
            onAddPoll={(v) => setActivePoll(v)}
            onDeletePoll={() => clearActivePoll()}
            readonlyPoll={!!editingEntry}
          />
          <div className="title-input">
            <FormControl
              id="submit-title"
              noStyles={true}
              type="text"
              className="accepts-emoji form-control px-3 py-1 w-full outline-none shadow-0"
              placeholder={i18next.t("submit.title-placeholder")}
              autoFocus={true}
              value={typedTitle}
              maxLength={SUBMIT_TITLE_MAX_LENGTH}
              readOnly={isDraftOnItsWay}
              dir={"auto"}
              onChange={(e) => applyTitle(e.target.value)}
              spellCheck={true}
            />
          </div>
          <div className="tag-input">
            <TagSelector tags={tags} maxItem={10} onChange={tagsChanged} />
          </div>
          <div
            className="body-input"
            role="presentation"
            onKeyDown={handleShortcuts}
            ref={postBodyRef}
          >
            <TextareaAutocomplete
              acceptCharset="UTF-8"
              id="the-editor"
              className="the-editor accepts-emoji form-control"
              as="textarea"
              placeholder={i18next.t("submit.body-placeholder")}
              value={body}
              onChange={(e: { target: { value: string } }) => {
                setBody(e.target.value);
              }}
              readOnly={isDraftOnItsWay}
              disableRows={true}
              maxrows={100}
              dir={"auto"}
              spellCheck={true}
            />
          </div>
          {activeUser ? (
            <AvailableCredits
              className="mr-2"
              operation="comment_operation"
              username={activeUser.username}
            />
          ) : (
            <></>
          )}
          <EditorPanelActions
            onClear={clear}
            advanced={advanced}
            getHasAdvanced={getHasAdvanced}
            setAdvanced={setAdvanced}
            editingEntry={editingEntry}
            editingDraft={editingDraft}
          />
        </div>
        <div className="flex-spacer" />
        {advanced && (
          <div className="advanced-panel">
            <div className="panel-header">
              <h2 className="panel-header-title">{i18next.t("submit.advanced")}</h2>
            </div>
            <div className="panel-body">
              <div className="container px-3">
                {editingEntry === null && (
                  <>
                    <div className="grid grid-cols-12 mb-4">
                      <div className="col-span-12 sm:col-span-3">
                        <label>{i18next.t("submit.reward")}</label>
                      </div>
                      <div className="col-span-12 sm:col-span-9">
                        <FormControl
                          type="select"
                          value={reward}
                          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                            setReward(e.target.value as RewardType);
                          }}
                        >
                          <option value="default">{i18next.t("submit.reward-default")}</option>
                          <option value="sp">{i18next.t("submit.reward-sp")}</option>
                          <option value="dp">{i18next.t("submit.reward-dp")}</option>
                        </FormControl>
                        <small className="text-gray-600 dark:text-gray-400">
                          {i18next.t("submit.reward-hint")}
                        </small>
                      </div>
                    </div>
                    <div className="grid grid-cols-12 mb-4">
                      <div className="col-span-12 sm:col-span-3">
                        <label>{i18next.t("submit.beneficiaries")}</label>
                      </div>
                      <div className="col-span-12 sm:col-span-9">
                        <BeneficiaryEditorDialog
                          author={activeUser?.username}
                          list={listedBeneficiaries}
                          lockedAccounts={hasThreeSpeakEmbed(body) ? [THREESPEAK_ACCOUNT] : []}
                          onAdd={(item) => {
                            const b = [...beneficiaries, item].sort((a, b) =>
                              a.account < b.account ? -1 : 1
                            );
                            setBeneficiaries(b);
                          }}
                          onDelete={(username) => {
                            const b = [
                              ...beneficiaries.filter(
                                (x: { account: string }) => x.account !== username
                              )
                            ];
                            setBeneficiaries(b);
                          }}
                        />
                        <small className="text-gray-600 dark:text-gray-400">
                          {i18next.t("submit.beneficiaries-hint")}
                        </small>
                      </div>
                    </div>
                  </>
                )}
                <div className="grid grid-cols-12 mb-4">
                  <div className="col-span-12 sm:col-span-3">
                    <label>{i18next.t("submit.description")}</label>
                  </div>
                  <div className="col-span-12 sm:col-span-9">
                    <FormControl
                      type="textarea"
                      value={description ?? ""}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                        setDescription(e.target.value);
                      }}
                      rows={3}
                      maxLength={SUBMIT_DESCRIPTION_MAX_LENGTH}
                    />
                    <small className="text-gray-600 dark:text-gray-400">
                      {usableDescription(description) ??
                        postBodySummary(body, SUBMIT_DESCRIPTION_MAX_LENGTH)}
                    </small>
                  </div>
                </div>
                {editingEntry === null && (
                  <EcencyConfigManager.Conditional
                    condition={({ visionFeatures }) => visionFeatures.schedules.enabled}
                  >
                    <div className="grid grid-cols-12 mb-4">
                      <div className="col-span-12 sm:col-span-3">
                        <label>{i18next.t("submit.schedule")}</label>
                      </div>
                      <div className="col-span-12 sm:col-span-9">
                        <PostSchedulerDialog
                          date={schedule ? dayjs(schedule) : null}
                          onChange={(d) => {
                            setSchedule(d ? d.toISOString() : null);
                          }}
                        />
                        <div className="text-sm text-gray-600 dark:text-gray-400">
                          {i18next.t("submit.schedule-hint")}
                        </div>
                      </div>
                    </div>
                  </EcencyConfigManager.Conditional>
                )}
                {editingEntry === null && tags?.length > 0 && isCommunity(tags[0]) && (
                  <div className="grid grid-cols-12 mb-4">
                    <div className="col-span-12 sm:col-span-3" />
                    <div className="col-span-12 sm:col-span-9">
                      <FormControl
                        type="checkbox"
                        isToggle={true}
                        id="reblog-switch"
                        label={i18next.t("submit.reblog")}
                        checked={reblogSwitch}
                        onChange={(v) => {
                          setReblogSwitch(v);
                        }}
                      />
                      <small className="text-gray-600 dark:text-gray-400">
                        {i18next.t("submit.reblog-hint")}
                      </small>
                    </div>
                  </div>
                )}
                {thumbnails?.length > 0 && (
                  <div className="grid grid-cols-12 mb-4">
                    <div className="col-span-12 sm:col-span-3">
                      <label>{i18next.t("submit.thumbnail")}</label>
                    </div>
                    <div className="col-span-12 sm:col-span-9 flex flex-wrap selection-container">
                      {Array.from(new Set(thumbnails)).map((item, i) => {
                        let selectedItem = selectedThumbnail;
                        switch (selectedItem) {
                          case "":
                            selectedItem = thumbnails[0];
                            break;
                        }
                        if (!thumbnails.includes(selectedThumbnail ?? "")) {
                          selectedItem = thumbnails[0];
                        }
                        return (
                          <div className="relative" key={item + i}>
                            <div
                              className={`selection-item shadow ${
                                selectedItem === item ? "selected" : ""
                              } mr-3 mb-2`}
                              style={{
                                backgroundImage: cssUrl(proxifyImageSrc(item, 260, 200))
                              }}
                              role="button"
                              tabIndex={0}
                              aria-label={i18next.t("publish.thumb-selection", {
                                defaultValue: "Select thumbnail"
                              })}
                              aria-pressed={selectedItem === item}
                              onClick={() => setSelectedThumbnail(item)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setSelectedThumbnail(item);
                                }
                              }}
                              key={item}
                            />
                            {selectedItem === item && (
                              <div className="text-green check absolute bg-white rounded-full p-1 flex justify-center items-center [&>svg]:size-6">
                                {checkSvg}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <EditorActions
              isDraftEmpty={isDraftEmpty}
              drafts={drafts}
              setDrafts={setDrafts}
              onClear={clear}
              editingDraft={editingDraft}
              editingEntry={editingEntry}
              schedule={schedule}
              title={title}
              tags={tags}
              body={body}
              reward={reward}
              reblogSwitch={reblogSwitch}
              beneficiaries={beneficiaries}
              description={description}
              selectedThumbnail={selectedThumbnail}
              validate={validate}
              validateDraft={validateDraft}
              onDraftCreated={draftCreated}
            />
          </div>
        )}
        {!advanced && (
          <div className="preview-panel">
            <div className="panel-header">
              <h2 className="panel-header-title">{i18next.t("submit.preview")}</h2>
              <WordCount selector=".preview-body" watch={true} />
            </div>
            <SubmitPreviewContent title={preview.title} body={preview.body} tags={preview.tags} />
            <EditorActions
              isDraftEmpty={isDraftEmpty}
              drafts={drafts}
              setDrafts={setDrafts}
              onClear={clear}
              editingDraft={editingDraft}
              editingEntry={editingEntry}
              schedule={schedule}
              title={title}
              tags={tags}
              body={body}
              reward={reward}
              reblogSwitch={reblogSwitch}
              beneficiaries={beneficiaries}
              description={description}
              selectedThumbnail={selectedThumbnail}
              validate={validate}
              validateDraft={validateDraft}
              onDraftCreated={draftCreated}
            />
          </div>
        )}
      </div>
    </>
  );
}

export const SubmitWithProvidersPage = (props: Props) => {
  const { path, username, permlink, draftId } = props;
  const { isEntry, isDraft } = useEntryTypeDetection(path, username, permlink, draftId);

  return (
    <SubmitBodyProvider>
      <PollsManager persist={!isEntry && !isDraft}>
        <Submit {...props} />
      </PollsManager>
    </SubmitBodyProvider>
  );
};
