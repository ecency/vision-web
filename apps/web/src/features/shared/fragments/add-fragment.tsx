import i18next from "i18next";
import { FragmentForm } from "./fragment-form";
import { useAddFragment } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useCallback } from "react";
import { getAccessToken } from "@/utils";
import { error } from "../feedback";

interface Props {
  onAdd: () => void;
  onCancel: () => void;
}

export function AddFragment({ onAdd, onCancel }: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username ?? "";
  const accessToken = activeUser ? getAccessToken(activeUser.username) : undefined;
  const { mutateAsync: addFragment, isPending } = useAddFragment(
    username,
    accessToken
  );

  const submit = useCallback(
    async (title: string, body: string) => {
      try {
        await addFragment({ title, body });
      } catch {
        return error(i18next.t("g.server-error"));
      }
      onAdd();
    },
    [addFragment, onAdd]
  );

  if (!activeUser) {
    return null;
  }

  return (
    <FragmentForm
      onCancel={onCancel}
      isLoading={isPending}
      onSubmit={submit}
      submitButtonText={i18next.t("g.add")}
    />
  );
}
