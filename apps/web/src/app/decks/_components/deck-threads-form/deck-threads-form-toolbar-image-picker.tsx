import React, { useRef, useState } from "react";
import { Button } from "@ui/button";
import { UilImage, UilLink, UilUpload } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { Tooltip } from "@ui/tooltip";
import { AddImage } from "@/features/shared/editor-toolbar/add-image";
import { GalleryDialog } from "@/features/shared/gallery";
import { EcencyConfigManager } from "@/config";
import { Dropdown, DropdownItemWithIcon, DropdownMenu, DropdownToggle } from "@ui/dropdown";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { isAcceptedImageFilename } from "@/utils/image-upload-formats";

interface Props {
  onPickImage: (file: File) => void;
  onAddImage: (link: string, name: string) => void;
}

export const DeckThreadsFormToolbarImagePicker = ({ onPickImage, onAddImage }: Props) => {
  const { activeUser } = useActiveAccount();

  const fileInputRef = useRef<any>(null);

  const [imagePickInitiated, setImagePickInitiated] = useState(false);
  const [galleryPickInitiated, setGalleryPickInitiated] = useState(false);

  const onImagePick = (text: string, url: string) => {
    onAddImage(url, text);
  };

  const checkFile = (filename: string) => isAcceptedImageFilename(filename);

  const fileInputChanged = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = Array.from(e.target.files as FileList).find((i) => checkFile(i.name));

    if (file) {
      e.stopPropagation();
      e.preventDefault();
      onPickImage(file);
    }

    // reset input
    e.target.value = "";
  };

  return (
    <div className="deck-threads-form-toolbar-image-picker">
      {activeUser && (
        <Tooltip content={i18next.t("editor-toolbar.image")}>
          <Dropdown>
            <DropdownToggle>
              <Button icon={<UilImage />} appearance="gray-link" noPadding={true} aria-label={i18next.t("editor-toolbar.image")} aria-haspopup="menu" />
            </DropdownToggle>
            <DropdownMenu>
              <DropdownItemWithIcon
                onClick={() => setImagePickInitiated(true)}
                icon={<UilLink />}
                label={i18next.t("editor-toolbar.link-image")}
              />
              <DropdownItemWithIcon
                onClick={(e) => {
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
                  onClick={(e) => {
                    e.stopPropagation();
                    setGalleryPickInitiated(true);
                  }}
                  icon={<UilImage />}
                  label={i18next.t("editor-toolbar.gallery")}
                />
              </EcencyConfigManager.Conditional>
            </DropdownMenu>
          </Dropdown>
        </Tooltip>
      )}
      {imagePickInitiated && (
        <AddImage
          onHide={() => setImagePickInitiated(false)}
          onSubmit={(text: string, link: string) => {
            onImagePick(text, link);
            setImagePickInitiated(false);
          }}
        />
      )}
      {galleryPickInitiated && activeUser && (
        <GalleryDialog
          show={galleryPickInitiated}
          setShow={setGalleryPickInitiated}
          onPick={(url: string) => {
            const fileName = "";
            onImagePick(fileName, url);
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
