import React from "react";
import i18next from "i18next";
import { Button } from "@ui/button";
import { UilMultiply, UilSpinner } from "@tooni/iconscout-unicons-react";

/** In the place of a picture that is on its way. The cross gives it up. */
export const WaveImageUploading = ({ onCancel }: { onCancel: () => void }) => (
  <div
    role="status"
    className="animate-fade-in-up w-fit rounded-2xl border border-[--border-color] mb-3 pl-4 pr-1 py-1 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400"
  >
    <UilSpinner className="size-4 animate-spin" />
    {i18next.t("ecency-images.uploading")}
    <Button
      appearance="gray-link"
      size="sm"
      icon={<UilMultiply />}
      onClick={onCancel}
      aria-label={i18next.t("g.cancel")}
    />
  </div>
);
