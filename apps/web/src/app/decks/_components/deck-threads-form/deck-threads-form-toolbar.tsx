import React, { useContext, useState } from "react";
import i18next from "i18next";
import { DeckThreadsFormToolbarImagePicker } from "./deck-threads-form-toolbar-image-picker";
import { DeckThreadsFormEmojiPicker } from "./deck-threads-form-emoji-picker";
import { Button } from "@ui/button";
import { UilChart, UilMicrophone } from "@tooni/iconscout-unicons-react";
import { LoginRequired } from "@/features/shared/login-required";
import { LazyDictationDialog } from "@/app/publish/_components/lazy-dictation-dialog";
import { PollsContext, PollsCreation } from "@/features/polls";

interface Props {
  isEdit: boolean;
  onPickImage: (file: File) => void;
  onAddImage: (url: string, name: string) => void;
  onEmojiPick: (value: string) => void;
  /** One call per transcribed segment; the dialog stays open between them. */
  onDictation: (text: string) => void;
  onAddVideo: (value: string) => void;
}

export const DeckThreadsFormToolbar = ({
  isEdit,
  onPickImage,
  onAddImage,
  onEmojiPick,
  onDictation,
  onAddVideo
}: Props) => {
  const { activePoll, setActivePoll, clearActivePoll } = useContext(PollsContext);
  const [show, setShow] = useState(false);
  const [showDictation, setShowDictation] = useState(false);

  return (
    <div className="deck-threads-form-toolbar">
      <DeckThreadsFormToolbarImagePicker onPickImage={onPickImage} onAddImage={onAddImage} />
      <DeckThreadsFormEmojiPicker onPick={onEmojiPick} />
      <LoginRequired promptOnAnon={true}>
        <Button
          appearance="gray-link"
          icon={<UilMicrophone />}
          onClick={() => setShowDictation(true)}
          aria-label={i18next.t("publish.action-bar.dictation")}
          title={i18next.t("publish.action-bar.dictation")}
          aria-haspopup="dialog"
          aria-expanded={showDictation}
        />
      </LoginRequired>
      {/* The poll of a published wave stays as it is, and out of the stored one of a new wave. */}
      {!isEdit && (
        <>
          <Button
            appearance="gray-link"
            icon={<UilChart />}
            onClick={() => setShow(true)}
            aria-label={i18next.t("polls.add-poll", { defaultValue: "Add poll" })}
          />
          <PollsCreation
            existingPoll={activePoll}
            show={show}
            setShow={setShow}
            onAdd={setActivePoll}
            onDeletePoll={clearActivePoll}
          />
        </>
      )}
      {showDictation && (
        <LazyDictationDialog
          show={showDictation}
          setShow={setShowDictation}
          onInsert={onDictation}
        />
      )}
    </div>
  );
};
