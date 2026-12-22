"use client";

import React, { useCallback, useRef, useState } from "react";
import { Spinner } from "@ui/spinner";
import { Button, ButtonProps } from "@ui/button";
import { uploadSvg } from "@ui/svg";
import { useUploadImageMutation } from "@/api/sdk-mutations";
import { convertHeicToJpeg } from "@/utils/convert-heic";

interface UploadButtonProps {
  onEnd: (url: string) => void;
  /** Told when an upload starts and when it is over, whether it worked or not. */
  onUploading?: (uploading: boolean) => void;
  size?: ButtonProps["size"];
  className?: string;
  appearance?: ButtonProps["appearance"];
  "aria-label"?: string;
  title?: string;
  disabled?: boolean;
}

export function ImageUploadButton({
  onEnd,
  onUploading,
  size = "sm",
  className,
  appearance,
  disabled,
  ...restProps
}: UploadButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { mutateAsync: uploadImage } = useUploadImageMutation();
  // From the pick on: a photo can take seconds to convert before it is sent.
  const [isUploading, setIsUploading] = useState(false);

  const handleFileInput = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      // @ts-ignore
      const files = [...e.target.files];
      // The browser reports no change when the file the input holds is picked again.
      e.target.value = "";

      if (files.length === 0) {
        return;
      }

      let [file] = files;
      setIsUploading(true);
      onUploading?.(true);

      try {
        file = await convertHeicToJpeg(file);
        const response = await uploadImage({ file });
        onEnd(response.url);
      } catch {
        // The mutation has told the user.
      } finally {
        setIsUploading(false);
        onUploading?.(false);
      }
    },
    [onEnd, onUploading, uploadImage]
  );

  return (
    <>
      <Button
        size={size}
        disabled={isUploading || disabled}
        onClick={() => inputRef.current?.click()}
        icon={isUploading ? <Spinner className="size-3.5" /> : uploadSvg}
        className={className}
        appearance={appearance}
        aria-label={restProps["aria-label"]}
        title={restProps.title}
      />
      <input
        type="file"
        ref={inputRef}
        accept="image/*"
        style={{ display: "none" }}
        onChange={handleFileInput}
      />
    </>
  );
}
