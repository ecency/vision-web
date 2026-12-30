import React, { useCallback, useRef, useState } from "react";
import { Button } from "@ui/button";
import { UilImage, UilLink, UilUpload } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { AddImage } from "@/features/shared/editor-toolbar/add-image";
import { GalleryDialog } from "@/features/shared/gallery";
import { EcencyConfigManager } from "@/config";
import { Dropdown, DropdownItemWithIcon, DropdownMenu, DropdownToggle } from "@ui/dropdown";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { isAcceptedImageFilename } from "@/utils/image-upload-formats";

interface Props {
  onPickImage: (file: File) => void;
  onAddImage: (link: string, name: string) => void;
  disabled?: boolean;
}

export const WaveFormToolbarImagePicker = ({ onPickImage, onAddImage, disabled }: Props) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { activeUser } = useActiveAccount();

  const [imagePickInitiated, setImagePickInitiated] = useState(false);
  const [galleryPickInitiated, setGalleryPickInitiated] = useState(false);

  const handleImagePick = useCallback(
    (text: string, url: string) => {
      onAddImage(url, text);
    },
    [onAddImage]
  );

  const checkFile = useCallback((filename: string) => isAcceptedImageFilename(filename), []);

  const fileInputChanged = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = Array.from(e.target.files as FileList).find((i) => checkFile(i.name));

      if (file) {
        e.stopPropagation();
        e.preventDefault();
        onPickImage(file);
      }

      // reset input
      e.target.value = "";
    },
    [checkFile, onPickImage]
  );

  return (
    <div className="deck-threads-form-toolbar-image-picker">
      {activeUser && !disabled && (
        <Dropdown>
          <DropdownToggle>
            <Button
              title={i18next.t("editor-toolbar.image")}
              icon={<UilImage />}
              appearance="gray-link"
              noPadding={true}
            />
          </DropdownToggle>
          <DropdownMenu>
            <DropdownItemWithIcon
              onClick={() => setImagePickInitiated(true)}
              icon={<UilLink />}
              label={i18next.t("editor-toolbar.link-image")}
            />
            <DropdownItemWithIcon
              onClick={(e: React.MouseEvent<HTMLElement>) => {
                e.stopPropagation();
                const el = fileInputRef.current;
                if (el) el.click();
              }}
              icon={<UilUpload />}
              label={i18next.t("editor-toolbar.upload")}
            />
            <EcencyConfigManager.Conditional
              condition={({ visionFeatures }) => visionFeatures.gallery.enabled}
            >
              <DropdownItemWithIcon
                onClick={(e: React.MouseEvent<HTMLElement>) => {
                  e.stopPropagation();
                  setGalleryPickInitiated(true);
                }}
                icon={<UilImage />}
                label={i18next.t("editor-toolbar.gallery")}
              />
            </EcencyConfigManager.Conditional>
          </DropdownMenu>
        </Dropdown>
      )}
      {imagePickInitiated && (
        <AddImage
          onHide={() => setImagePickInitiated(false)}
          onSubmit={(text: string, link: string) => {
            handleImagePick(text, link);
            setImagePickInitiated(false);
          }}
        />
      )}
      {galleryPickInitiated && activeUser && (
        <GalleryDialog
          show={galleryPickInitiated}
          setShow={setGalleryPickInitiated}
          onPick={(url) => {
            handleImagePick("", url);
            setGalleryPickInitiated(false);
          }}
        />
      )}
      <input
        onChange={fileInputChanged}
        className="file-input"
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
      />
    </div>
  );
};
