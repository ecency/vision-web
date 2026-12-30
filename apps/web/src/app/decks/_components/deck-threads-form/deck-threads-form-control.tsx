import React, { useContext, useRef } from "react";
import TextareaAutosize from "react-textarea-autosize";
import { DeckThreadsFormToolbar } from "./deck-threads-form-toolbar";
import { useTextareaDictation } from "@/features/waves/components/wave-form/use-textarea-dictation";
import { WaveImageUploading } from "@/features/waves/components/wave-form/wave-image-uploading";
import { PollsContext, PollWidget } from "@/features/polls";
import i18next from "i18next";
import { closeSvg } from "@ui/svg";
import Image from "next/image";

interface Props {
  isEdit: boolean;
  limit: number;
  text: string;
  setText: (v: string) => void;
  video: string | undefined;
  selectedImage: string | undefined;
  onClearImage: () => void;
  isUploading: boolean;
  onCancelUpload: () => void;
  onPickImage: (file: File) => void;
  onAddImage: (url: string, name: string) => void;
  onAddVideo: (value: string | undefined) => void;
  placeholder?: string;
  onTextareaFocus: () => void;
}

export const DeckThreadsFormControl = ({
  isEdit,
  limit,
  text: rawText,
  setText,
  isUploading,
  onCancelUpload,
  onPickImage,
  onAddImage,
  selectedImage,
  onClearImage,
  placeholder,
  onTextareaFocus,
  onAddVideo,
  video
}: Props) => {
  const { activePoll } = useContext(PollsContext);
  // undefined after a post clears the draft (useLocalStorage's remove). Passed
  // through, value={undefined} made the textarea uncontrolled and it kept showing
  // the posted text; emoji inserted "undefined" and dictation copied the old post.
  const text = rawText ?? "";
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // At the caret, like the wave composer.
  const handleDictation = useTextareaDictation(textareaRef, text, setText);

  // The video markup may not match, in which case there is no thumbnail to show.
  const videoThumbnail = (
    (video ? /<center>\[!\[](.*)].*<\/center>/.exec(video)?.[1] : undefined) ?? ""
  )
    .replace("(", "")
    .replace(")", "");

  return (
    <>
      <div className="comment-body">
        <div className="editor">
          <TextareaAutosize
            className="editor-control"
            placeholder={placeholder ?? i18next.t("decks.threads-form.input-placeholder")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={onTextareaFocus}
            ref={textareaRef}
          />
          <div className="length-prompt">{text.length}/{limit}</div>
        </div>
        {selectedImage && (
          <div className="deck-threads-form-selected-image border border-[--border-color] my-3">
            <div className="type">image</div>
            <Image width={1000} height={1000} src={selectedImage} alt="" />
            <div
              className="remove [&>svg]:size-4"
              role="button"
              tabIndex={0}
              aria-label={i18next.t("g.delete", { defaultValue: "Remove" })}
              onClick={() => onClearImage()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onClearImage();
                }
              }}
            >
              {closeSvg}
            </div>
          </div>
        )}
        {isUploading && <WaveImageUploading onCancel={onCancelUpload} />}
        {video && (
          <div className="deck-threads-form-selected-image border border-[--border-color] my-3">
            <div className="type">video</div>
            {videoThumbnail && <Image width={1000} height={1000} src={videoThumbnail} alt="" />}
            <div
              className="remove [&>svg]:size-4"
              role="button"
              tabIndex={0}
              aria-label={i18next.t("g.delete", { defaultValue: "Remove" })}
              onClick={() => onAddVideo(undefined)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onAddVideo(undefined);
                }
              }}
            >
              {closeSvg}
            </div>
          </div>
        )}
        {activePoll && (
          <div className="py-4">
            <PollWidget compact={true} poll={activePoll} isReadOnly={true} />
          </div>
        )}
        <DeckThreadsFormToolbar
          isEdit={isEdit}
          onPickImage={onPickImage}
          onAddImage={onAddImage}
          onEmojiPick={(v) => setText(`${text}${v}`)}
          onDictation={handleDictation}
          onAddVideo={onAddVideo}
        />
      </div>
    </>
  );
};
