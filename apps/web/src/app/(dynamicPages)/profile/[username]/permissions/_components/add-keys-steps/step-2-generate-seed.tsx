import { Button } from "@/features/ui";
import { useDownloadKeys } from "@/features/wallet";
import { UilArrowLeft, UilArrowRight, UilCopyAlt, UilEnvelope, UilSync } from "@tooni/iconscout-unicons-react";
import { useIsMobile } from "@/utils/is-mobile";
import { openInNewTab } from "@/utils/open-in-new-tab";
import i18next from "i18next";
import { useCallback, useState } from "react";
import { success } from "@/features/shared";
import { useCopyToClipboard } from "react-use";

interface Props {
  username: string;
  masterPassword: string;
  /** This password's file was already downloaded: going on needs no second one. */
  isDownloaded: boolean;
  /** The new password takes the place of the old one: the user says it is saved first. */
  replacesPassword?: boolean;
  /** The keys of the account are not known yet. */
  isLoading?: boolean;
  onRegenerate: () => void;
  onNext: () => void;
  onBack?: () => void;
}

export function Step2GenerateSeed({
  username,
  masterPassword,
  isDownloaded,
  replacesPassword,
  isLoading,
  onRegenerate,
  onNext,
  onBack
}: Props) {
  const [_, copy] = useCopyToClipboard();
  const isMobile = useIsMobile();
  const downloadKeys = useDownloadKeys(masterPassword, username);

  const handleCopy = useCallback(() => {
    copy(masterPassword);
    success(i18next.t("communities-create.password-copied"));
  }, [masterPassword, copy]);

  // The user's own mail app: the password does not pass through Ecency. No link,
  // so that it is in no address a click tracker could read.
  const handleEmail = useCallback(() => {
    const subject = i18next.t("permissions.new-password.email-subject", { username });
    const body = i18next.t("permissions.new-password.email-body", {
      username,
      password: masterPassword
    });
    // A mail address has CRLF for a new line; with less, some programs join the lines.
    const url = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`;
    // Mail read in the browser would open in place of this page, and the password with it.
    if (isMobile) window.location.assign(url);
    else openInNewTab(url);
  }, [isMobile, masterPassword, username]);

  // Another password needs saving again.
  const [savedPassword, setSavedPassword] = useState("");
  const isSaved = savedPassword === masterPassword;

  const handleContinue = useCallback(() => {
    if (!isDownloaded) downloadKeys();
    onNext();
  }, [downloadKeys, isDownloaded, onNext]);

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
        <h3 className="font-semibold text-yellow-900 dark:text-yellow-100 mb-2">
          {i18next.t(
            replacesPassword
              ? "permissions.new-password.save-title"
              : "permissions.add-keys.step2.warning-title"
          )}
        </h3>
        {replacesPassword ? (
          <p className="text-sm text-yellow-800 dark:text-yellow-200">
            {i18next.t("permissions.new-password.save-text")}
          </p>
        ) : (
          <ul className="text-sm text-yellow-800 dark:text-yellow-200 space-y-1 list-disc list-inside">
            <li>{i18next.t("permissions.add-keys.step2.warning1")}</li>
            <li>{i18next.t("permissions.add-keys.step2.warning2")}</li>
            <li>{i18next.t("permissions.add-keys.step2.warning3")}</li>
          </ul>
        )}
      </div>

      <div>
        <div className="text-lg font-semibold">
          {replacesPassword
            ? i18next.t("permissions.new-password.password-title")
            : i18next.t("permissions.add-keys.step2.master-password-title", {
                defaultValue: "Your new master password"
              })}
        </div>
        {!replacesPassword && (
          <div className="opacity-50 text-sm mt-1">
            {i18next.t("permissions.add-keys.step2.master-password-description", {
              defaultValue: "Save this master password securely. It derives all your account keys."
            })}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button icon={<UilCopyAlt />} appearance="gray-link" size="sm" onClick={handleCopy} aria-label={i18next.t("manage-authorities.copy")} />
        <Button icon={<UilSync />} appearance="gray-link" size="sm" onClick={onRegenerate} aria-label={i18next.t("permissions.add-keys.step2.regenerate", { defaultValue: "Regenerate" })} />
      </div>

      <div className="border border-[--border-color] p-4 rounded-xl">
        <span className="font-mono text-sm break-all">{masterPassword}</span>
      </div>

      <div>
        <Button appearance="gray" size="sm" icon={<UilEnvelope />} onClick={handleEmail}>
          {i18next.t("permissions.new-password.email")}
        </Button>
        <div className="text-sm text-gray-600 dark:text-gray-400 mt-2">
          {i18next.t("permissions.new-password.email-hint")}
        </div>
      </div>

      {!isDownloaded && (
        <div className="text-sm text-gray-600 dark:text-gray-400">
          {replacesPassword
            ? i18next.t("permissions.new-password.file-hint")
            : i18next.t("permissions.add-keys.step2.master-password-hint", {
                defaultValue:
                  "Clicking continue will download a file with your master password and all derived keys."
              })}
        </div>
      )}

      {replacesPassword && (
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={isSaved}
            onChange={(e) => setSavedPassword(e.target.checked ? masterPassword : "")}
          />
          {i18next.t("permissions.new-password.saved")}
        </label>
      )}

      <div className={`flex mt-4 ${onBack ? "justify-between" : "justify-end"}`}>
        {onBack && (
          <Button appearance="gray-link" icon={<UilArrowLeft />} onClick={onBack}>
            {i18next.t("g.back")}
          </Button>
        )}
        <Button
          icon={<UilArrowRight />}
          size="sm"
          disabled={isLoading || (replacesPassword && !isSaved)}
          onClick={handleContinue}
        >
          {i18next.t("g.continue")}
        </Button>
      </div>
    </div>
  );
}
