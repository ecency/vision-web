import React, { useContext, useEffect, useRef, useState } from "react";
import "./_index.scss";
import { DeckThreadsFormContext } from "./deck-threads-form-manager";
import { DeckThreadsFormControl } from "./deck-threads-form-control";
import { DeckThreadsFormThreadSelection } from "./deck-threads-form-thread-selection";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { DeckThreadsCreatedRecently } from "./deck-threads-created-recently";
import { IdentifiableEntry, ThreadItemEntry } from "../columns/deck-threads-manager";
import useClickAway from "react-use/lib/useClickAway";
import { isInOwnDropdownMenu } from "@ui/dropdown";
import { Button } from "@ui/button";
import { Alert } from "@ui/alert";
import { Entry } from "@/entities";
import { entryKey } from "@ecency/sdk";
import { useDraftStorage } from "@/core/hooks/use-draft-storage";
import { useGlobalStore } from "@/core/global-store";
import { PollsContext, PollsManager, useEntryPollExtractor } from "@/features/polls";
import { draftOf, splitWaveBody } from "@/features/waves/components/wave-form/composer-draft";
import { useWaveImageUpload } from "@/features/waves/components/wave-form/use-wave-image-upload";
import { usePublishHandoffWriter } from "@/app/publish/_hooks";
import { PREFIX } from "@/utils/local-storage";
import { isBlankBody } from "@/utils";
import i18next from "i18next";
import { AvailableCredits, UserAvatar, error } from "@/features/shared";
import { arrowLeftSvg } from "@ui/svg";
import { classNameObject } from "@ui/util";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { openInNewTab } from "@/utils/open-in-new-tab";

export * from "./deck-threads-form-manager";

interface Props {
  className?: string;
  inline?: boolean;
  placeholder?: string;
  replySource?: Entry;
  onSuccess?: (reply: Entry) => void;
  hideAvatar?: boolean;
  entry?: ThreadItemEntry;
}

// One composer per target, as WaveForm: each has a draft of its own.
export const DeckThreadsForm = (props: Props) => {
  const { entry, replySource } = props;

  return (
    <PollsManager
      key={entry ? entryKey(entry) : draftOf(replySource)}
      persist={!entry}
      storageKey={PREFIX + "_dtf_pll" + draftOf(replySource)}
    >
      <DeckThreadsFormComponent {...props} />
    </PollsManager>
  );
};

const DeckThreadsFormComponent = ({
  className,
  inline,
  placeholder,
  replySource,
  onSuccess,
  hideAvatar = false,
  entry
}: Props) => {
  const rootRef = useRef(null);
  useClickAway(rootRef, (e) => {
    // Its toolbar menus render in a portal outside the form.
    if (isInOwnDropdownMenu(rootRef.current, e.target)) return;
    setFocused(false);
  });

  const { activeUser } = useActiveAccount();
  const toggleUIProp = useGlobalStore((s) => s.toggleUiProp);
  const { setShow, create, createReply } = useContext(DeckThreadsFormContext);
  const { activePoll, setActivePoll, clearActivePoll, clearForm } = useContext(PollsContext);

  const stageForPublish = usePublishHandoffWriter();
  const [threadHost, setThreadHost] = useLocalStorage(PREFIX + "_dtf_th", "ecency.waves");
  // An edit starts from the published wave, once, and is not a draft (see WaveForm).
  const isDraft = !entry;
  const draft = draftOf(replySource);
  const [published] = useState(() => splitWaveBody(entry?.body));
  const [text, setText, clearText] = useDraftStorage(
    isDraft,
    PREFIX + "_dtf_t" + draft,
    published.text
  );
  const [image, setImage, clearImage] = useDraftStorage(
    isDraft,
    PREFIX + "_dtf_i" + draft,
    published.image ?? ""
  );
  const [imageName, setImageName, clearImageName] = useDraftStorage(
    isDraft,
    PREFIX + "_dtf_in" + draft,
    published.imageName ?? ""
  );
  const [video, setVideo, clearVideo] = useDraftStorage<string | undefined>(
    isDraft,
    PREFIX + "_dtf_v" + draft,
    undefined
  );

  const showImage = (url: string, name: string) => {
    setImage(url);
    setImageName(name);
  };
  const { isUploading, uploadImage, cancelUpload } = useWaveImageUpload(
    activeUser?.username,
    showImage
  );

  const [disabled, setDisabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);

  const [lastCreatedThreadItem, setLastCreatedThreadItem] = useState<Entry | undefined>(undefined);

  useEffect(() => {
    setDisabled(isBlankBody(text) || !threadHost);
  }, [text, threadHost]);

  // Shown only: the edit keeps the poll as it was published.
  const poll = useEntryPollExtractor(entry);
  useEffect(() => {
    if (poll) {
      setActivePoll(poll);
    }
  }, [poll, setActivePoll]);

  // The rule of WaveForm.
  const isNewWave = !entry && !replySource;
  const limit = isNewWave ? 250 : 750;
  const tooLong = (text?.length ?? 0) > limit;
  const becomesPost = isNewWave && tooLong;
  // An edit stays where its wave is, whatever is chosen for new ones.
  const host = entry?.host ?? threadHost;

  const submit = async () => {
    if (!activeUser) {
      toggleUIProp("login");
      return;
    }

    if (disabled || isUploading) {
      return;
    }

    setLoading(true);
    try {
      let content = text!!;

      if (image) {
        content = `${content}<br>![${imageName ?? ""}](${image})`;
      }

      if (video) {
        content = `${content}<br>${video}`;
      }

      // A new thread that is too long is handed to the publish composer instead, with its
      // attachments.
      if (tooLong) {
        if (isNewWave) {
          stageForPublish(content);
          openInNewTab("/publish");
        } else {
          error(i18next.t("validation.max-length", { n: limit }));
        }
        return;
      }

      let threadItem: IdentifiableEntry;

      // Saved without a change: the form closes all the same.
      if (entry && content === entry.body) {
        onSuccess?.(entry);
        return;
      }

      if (replySource) {
        threadItem = (await createReply(
          replySource,
          content,
          entry,
          activePoll
        )) as IdentifiableEntry;
      } else {
        threadItem = (await create(
          host!!,
          content,
          entry,
          activePoll
        )) as IdentifiableEntry;
      }

      if (host) {
        threadItem.host = host;
      }
      threadItem.id = entryKey(threadItem);

      setLastCreatedThreadItem(threadItem);

      if (onSuccess) {
        onSuccess(threadItem);
      }
      cancelUpload();
      if (isDraft) {
        clearText();
        clearImage();
        clearImageName();
        clearVideo();
        clearActivePoll();
        clearForm();
      }
      i18next.t("decks.threads-form.successfully-created");
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const getSubmitButton = (size?: "sm") => (
    <Button
      onClick={submit}
      disabled={disabled || loading}
      isLoading={isUploading}
      className={"deck-toolbar-threads-form-submit "}
      size={size}
    >
      {!activeUser &&
        !entry &&
        !becomesPost &&
        i18next.t("decks.threads-form.login-and-publish")}
      {activeUser &&
        !entry &&
        !becomesPost &&
        (loading
          ? i18next.t("decks.threads-form.publishing")
          : i18next.t("decks.threads-form.publish"))}
      {becomesPost && i18next.t("decks.threads-form.create-regular-post")}
      {entry && i18next.t("decks.threads-form.save")}
    </Button>
  );

  return (
    <div
      ref={rootRef}
      className={classNameObject({
        "deck-toolbar-threads-form": true,
        inline,
        deck: !inline,
        focus: focused,
        ...(className && { [className]: !!className }),
        hideAvatar
      })}
      onClick={() => setFocused(true)}
    >
      {!inline && (
        <div className="deck-toolbar-threads-form-header">
          <Button appearance="link" onClick={() => setShow(false)} icon={arrowLeftSvg} aria-label={i18next.t("g.back", { defaultValue: "Back" })} />
          {getSubmitButton()}
        </div>
      )}
      <div className="deck-toolbar-threads-form-content">
        <div className="deck-toolbar-threads-form-body p-3">
          {!hideAvatar && <UserAvatar username={activeUser?.username ?? ""} size="medium" />}
          <div>
            {!inline && (
              <DeckThreadsFormThreadSelection host={threadHost} setHost={setThreadHost} />
            )}
            <DeckThreadsFormControl
              isEdit={!isDraft}
              limit={limit}
              video={video}
              text={text!!}
              setText={setText}
              selectedImage={image!!}
              isUploading={isUploading}
              onCancelUpload={cancelUpload}
              onPickImage={uploadImage}
              onAddImage={(url, name) => {
                cancelUpload();
                showImage(url, name);
              }}
              onAddVideo={setVideo}
              onClearImage={() => {
                setImage("");
                setImageName("");
              }}
              placeholder={placeholder}
              onTextareaFocus={() => setFocused(true)}
            />
            {inline && (
              <div className="flex items-center">
                {activeUser && (
                  <AvailableCredits username={activeUser.username} operation="comment_operation" />
                )}
                {getSubmitButton("sm")}
              </div>
            )}
          </div>
        </div>
        {inline && becomesPost && (
          <Alert appearance="warning">{i18next.t("decks.threads-form.max-length")}</Alert>
        )}
        {!inline && (
          <div className="deck-toolbar-threads-form-bottom">
            {becomesPost && (
              <Alert appearance="warning">{i18next.t("decks.threads-form.max-length")}</Alert>
            )}
            <DeckThreadsCreatedRecently
              lastEntry={lastCreatedThreadItem}
              setLastEntry={setLastCreatedThreadItem}
            />
            <div className="deck-toolbar-threads-form-footer">
              {activeUser && (
                <AvailableCredits username={activeUser.username} operation="comment_operation" />
              )}
              <Button
                className="whitespace-nowrap flex items-center"
                href="/publish"
                target="_blank"
                appearance="primary"
                outline={true}
                size="sm"
              >
                {i18next.t("decks.threads-form.create-regular-post")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
