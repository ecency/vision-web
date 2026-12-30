import { Button, Modal, ModalBody, ModalFooter, ModalHeader } from "@/features/ui";
import { UilExclamationTriangle } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useWelcomeGuide } from "../_hooks/use-welcome-guide";

interface Props {
  show: boolean;
  onHide: () => void;
  /** This post in the classic editor. */
  classicHref: string;
}

/** Shown before anything can be changed in a post that this editor would store with parts missing. */
export function PublishDroppedMarkupWarning({ show, onHide, classicHref }: Props) {
  // The guide of a first visit comes first: one dialog over the other hides this one.
  const [isGuideOpen] = useWelcomeGuide();

  return (
    <Modal
      centered={true}
      show={show && !isGuideOpen}
      onHide={onHide}
      aria-label={i18next.t("publish.dropped-markup.title")}
    >
      <ModalHeader closeButton={true} />
      <ModalBody className="flex flex-col items-center gap-4">
        <UilExclamationTriangle className="size-12 text-orange" />
        <div className="font-bold text-center">{i18next.t("publish.dropped-markup.title")}</div>
        <div className="text-center text-sm text-gray-600 dark:text-gray-400">
          {i18next.t("publish.dropped-markup.content")}
        </div>
      </ModalBody>
      <ModalFooter className="flex justify-end gap-2">
        <Button size="sm" appearance="gray" onClick={onHide}>
          {i18next.t("publish.dropped-markup.continue")}
        </Button>
        <Button size="sm" href={classicHref}>
          {i18next.t("publish.back-to-old")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
