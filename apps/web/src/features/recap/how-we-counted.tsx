"use client";

import i18next from "i18next";
import React, { useState } from "react";
import { Modal, ModalBody, ModalHeader } from "@ui/modal";

const POINTS = {
  account: ["active-day", "items", "words", "people", "bots", "rewards", "persona", "timing"],
  community: ["items", "community", "timing"]
} as const;

/** What each figure means and where it comes from. */
export function HowWeCounted({ className, kind = "account" }: { className?: string; kind?: keyof typeof POINTS }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setShow(true)}
        className={`border-0 bg-transparent p-0 text-sm font-semibold underline ${className ?? ""}`}
      >
        {i18next.t("recap.how-we-counted")}
      </button>
      <Modal show={show} onHide={() => setShow(false)} centered={true}>
        <ModalHeader closeButton={true}>{i18next.t("recap.how-we-counted")}</ModalHeader>
        <ModalBody>
          <ul className="m-0 flex flex-col gap-3 pl-5">
            {POINTS[kind].map((key) => (
              <li key={key}>{i18next.t(`recap.counted-${key}`)}</li>
            ))}
          </ul>
        </ModalBody>
      </Modal>
    </>
  );
}
