import { Button } from "@/features/ui";
import { useDownloadKeys } from "@/features/wallet";
import { UilCheckCircle } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { PasswordBox } from "./step-4-confirm";

interface Props {
  username: string;
  masterPassword: string;
  onClose: () => void;
}

export function NewPasswordDone({ username, masterPassword, onClose }: Props) {
  const downloadKeys = useDownloadKeys(masterPassword, username);

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      <UilCheckCircle className="size-16 text-green-500" />
      <h3 className="text-xl font-semibold">{i18next.t("permissions.new-password.done-title")}</h3>
      <p className="text-sm opacity-75">{i18next.t("permissions.new-password.done-text")}</p>
      <PasswordBox password={masterPassword} />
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
