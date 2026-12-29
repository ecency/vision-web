import { Fragment } from "@/entities";
import i18next from "i18next";
import { FragmentForm } from "./fragment-form";
import { useEditFragment } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useCallback } from "react";
import { getAccessToken } from "@/utils";
import { error } from "../feedback";

interface Props {
  item: Fragment;
  onUpdate: () => void;
  onCancel: () => void;
}

export function EditFragment({ item, onUpdate, onCancel }: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username ?? "";
  const accessToken = activeUser ? getAccessToken(activeUser.username) : undefined;
  const { mutateAsync: updateFragment, isPending: isUpdateLoading } = useEditFragment(
    username,
    accessToken
  );

  const submit = useCallback(
    async (title: string, body: string) => {
      try {
        await updateFragment({ fragmentId: item.id, title, body });
      } catch {
        return error(i18next.t("g.server-error"));
      }
      onUpdate();
    },
    [onUpdate, updateFragment, item.id]
  );

  if (!activeUser) {
    return null;
  }

  return (
    <FragmentForm
      initialData={{ title: item.title, body: item.body }}
      onSubmit={submit}
      onCancel={onCancel}
      isLoading={isUpdateLoading}
      submitButtonText={i18next.t("g.update")}
    />
  );
}
