"use client";

import { useState } from "react";
import i18next from "i18next";
import { Button } from "@/features/ui";
import { settleSave } from "../_hooks/use-draft-tab-coordinator";
import { UilExclamationTriangle, UilTimes } from "@tooni/iconscout-unicons-react";

interface Props {
  isActiveTab: boolean;
  /** Another tab saved a different text and is gone: this one saves nothing until its author decides. */
  isOutdated: boolean;
  draftId?: string;
  onKeepThisVersion: () => void;
}

export function PublishMultiTabWarning({
  isActiveTab,
  isOutdated,
  draftId,
  onKeepThisVersion
}: Props) {
  const [dismissed, setDismissed] = useState(false);

  // Don't show if this is the active tab or if user dismissed it. An outdated text
  // needs an answer, so that one cannot be dismissed.
  if (isActiveTab || (dismissed && !isOutdated)) {
    return null;
  }

  return (
    <div className="fixed top-16 md:top-24 left-0 right-0 z-40 mx-auto max-w-4xl px-4 animate-slide-down">
      <div className="bg-yellow-100 dark:bg-yellow-900 border-l-4 border-yellow-500 p-4 rounded-md shadow-lg flex items-start gap-3">
        <UilExclamationTriangle className="size-5 text-yellow-600 dark:text-yellow-400 flex-shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
            {isOutdated
              ? i18next.t("publish.outdated-tab.title")
              : i18next.t("publish.multi-tab-warning-title", {
                  defaultValue: "This draft is being edited in another tab"
                })}
          </p>
          <p className="text-xs text-yellow-700 dark:text-yellow-300 mt-1">
            {isOutdated
              ? i18next.t("publish.outdated-tab.content")
              : i18next.t("publish.multi-tab-warning-message", {
                  defaultValue:
                    "Auto-save is disabled in this tab to prevent conflicts. Changes made here will not be saved automatically."
                })}
          </p>
          {isOutdated && (
            <div className="flex flex-wrap gap-2 mt-3">
              <Button
                size="sm"
                onClick={() => {
                  if (draftId) settleSave(draftId);
                  window.location.assign(`/publish/drafts/${draftId}`);
                }}
              >
                {i18next.t("publish.outdated-tab.load")}
              </Button>
              <Button size="sm" appearance="gray" onClick={onKeepThisVersion}>
                {i18next.t("publish.outdated-tab.keep")}
              </Button>
            </div>
          )}
        </div>
        {!isOutdated && (
          <button
            onClick={() => setDismissed(true)}
            className="flex-shrink-0 text-yellow-600 dark:text-yellow-400 hover:text-yellow-800 dark:hover:text-yellow-200"
            aria-label="Dismiss"
          >
            <UilTimes className="size-5" />
          </button>
        )}
      </div>
    </div>
  );
}
