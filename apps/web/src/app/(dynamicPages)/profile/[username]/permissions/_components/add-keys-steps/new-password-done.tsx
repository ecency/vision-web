import { Button } from "@/features/ui";
import { useDownloadKeys } from "@/features/wallet";
import { success } from "@/features/shared";
import { UilCheckCircle, UilCopyAlt } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useCopyToClipboard } from "react-use";

interface Props {
  username: string;
  masterPassword: string;
  onClose: () => void;
}

export function NewPasswordDone({ username, masterPassword, onClose }: Props) {
  const downloadKeys = useDownloadKeys(masterPassword, username);
  const [_, copy] = useCopyToClipboard();

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      <UilCheckCircle className="size-16 text-green-500" />
      <h3 className="text-xl font-semibold">{i18next.t("permissions.new-password.done-title")}</h3>
      <p className="text-sm opacity-75">{i18next.t("permissions.new-password.done-text")}</p>
      {/* Not every browser saves a file: here the password can still be copied by hand. */}
      <div className="flex items-center gap-2 border border-[--border-color] p-4 rounded-xl">
        <span className="font-mono text-sm break-all">{masterPassword}</span>
        <Button
          icon={<UilCopyAlt />}
          appearance="gray-link"
          size="sm"
          onClick={() => {
            copy(masterPassword);
            success(i18next.t("communities-create.password-copied"));
          }}
          aria-label={i18next.t("manage-authorities.copy")}
        />
      </div>
      <p className="text-sm">{i18next.t("permissions.new-password.done-old-password")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button appearance="gray" onClick={downloadKeys}>
          {i18next.t("permissions.new-password.download-again")}
        </Button>
        <Button onClick={onClose}>{i18next.t("g.close")}</Button>
      </div>
    </div>
  );
}
