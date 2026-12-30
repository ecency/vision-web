"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { uploadImageWithRetryPrompt } from "@/api/sdk-mutations/upload-image-retry";
import { convertHeicToJpeg } from "@/utils/convert-heic";

/**
 * The picture a composer waits for. A wave holds one: a later choice takes the place of an upload
 * on its way. The upload ends with the form and with the session it was started in.
 */
export function useWaveImageUpload(
  username: string | null | undefined,
  onUploaded: (url: string, name: string) => void
) {
  const [isUploading, setIsUploading] = useState(false);
  const running = useRef<AbortController | undefined>(undefined);

  const cancelUpload = useCallback(() => {
    running.current?.abort();
    running.current = undefined;
    setIsUploading(false);
  }, []);

  useEffect(() => cancelUpload, [username, cancelUpload]);

  const uploadImage = async (file: File) => {
    if (!username) {
      return;
    }
    cancelUpload();
    const upload = new AbortController();
    running.current = upload;
    setIsUploading(true);
    try {
      const picture = await convertHeicToJpeg(file);
      const url = await uploadImageWithRetryPrompt(picture, username, upload.signal, (isAsking) => {
        if (running.current === upload) {
          setIsUploading(!isAsking);
        }
      });
      if (url && running.current === upload) {
        onUploaded(url, file.name);
      }
    } finally {
      if (running.current === upload) {
        cancelUpload();
      }
    }
  };

  return { isUploading, uploadImage, cancelUpload };
}
