import { Button } from "@/features/ui";
import { useDownloadKeys } from "@/features/wallet";
import { UilArrowLeft, UilArrowRight, UilCopyAlt, UilSync } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useCallback } from "react";
import { success } from "@/features/shared";
import { useCopyToClipboard } from "react-use";

interface Props {
  username: string;
  masterPassword: string;
  /** This password's file was already downloaded: going on needs no second one. */
  isDownloaded: boolean;
  onRegenerate: () => void;
  onNext: () => void;
  onBack?: () => void;
}

export function Step2GenerateSeed({
  username,
  masterPassword,
  isDownloaded,
  onRegenerate,
  onNext,
  onBack
}: Props) {
  const [_, copy] = useCopyToClipboard();
  const downloadKeys = useDownloadKeys(masterPassword, username);

  const handleCopy = useCallback(() => {
    copy(masterPassword);
    success(i18next.t("onboard.copy-password"));
  }, [masterPassword, copy]);

  const handleContinue = useCallback(() => {
    if (!isDownloaded) downloadKeys();
    onNext();
  }, [downloadKeys, isDownloaded, onNext]);

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
        <h3 className="font-semibold text-yellow-900 dark:text-yellow-100 mb-2">
          {i18next.t("permissions.add-keys.step2.warning-title")}
        </h3>
        <ul className="text-sm text-yellow-800 dark:text-yellow-200 space-y-1 list-disc list-inside">
          <li>{i18next.t("permissions.add-keys.step2.warning1")}</li>
          <li>{i18next.t("permissions.add-keys.step2.warning2")}</li>
          <li>{i18next.t("permissions.add-keys.step2.warning3")}</li>
        </ul>
      </div>

      <div>
        <div className="text-lg font-semibold">
          {i18next.t("permissions.add-keys.step2.master-password-title", {
            defaultValue: "Your new master password"
          })}
        </div>
        <div className="opacity-50 text-sm mt-1">
          {i18next.t("permissions.add-keys.step2.master-password-description", {
            defaultValue: "Save this master password securely. It derives all your account keys."
          })}
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button icon={<UilCopyAlt />} appearance="gray-link" size="sm" onClick={handleCopy} aria-label={i18next.t("g.copy", { defaultValue: "Copy" })} />
        <Button icon={<UilSync />} appearance="gray-link" size="sm" onClick={onRegenerate} aria-label={i18next.t("permissions.add-keys.step2.regenerate", { defaultValue: "Regenerate" })} />
      </div>

      <div className="border border-[--border-color] p-4 rounded-xl">
        <span className="font-mono text-sm break-all">{masterPassword}</span>
      </div>

      {!isDownloaded && (
        <div className="text-sm text-gray-600 dark:text-gray-400">
          {i18next.t("permissions.add-keys.step2.master-password-hint", {
            defaultValue: "Clicking continue will download a file with your master password and all derived keys."
          })}
        </div>
      )}

      <div className={`flex mt-4 ${onBack ? "justify-between" : "justify-end"}`}>
        {onBack && (
          <Button appearance="gray-link" icon={<UilArrowLeft />} onClick={onBack}>
            {i18next.t("g.back")}
          </Button>
        )}
        <Button icon={<UilArrowRight />} size="sm" onClick={handleContinue}>
          {i18next.t("g.continue")}
        </Button>
      </div>
    </div>
  );
}
