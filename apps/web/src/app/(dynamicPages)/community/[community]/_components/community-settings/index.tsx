import { formatError } from "@/api/format-error";
import { useUpdateCommunity } from "@/api/mutations";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { Community } from "@/entities";
import { error } from "@/features/shared";
import { getSdkAuthContext, normalizeBeneficiaryWeight } from "@/utils";
import {
  communityAboutProblem,
  communityTextProblem,
  communityTitleProblem
} from "@/utils/community-limits";
import { accountExists, isValidAccountName, normalizeAccountName } from "@/utils/hive-account-name";
import { getUser } from "@/utils/user-token";
import { getAccountFullQueryOptions, useAccountUpdate } from "@ecency/sdk";
import { yupResolver } from "@hookform/resolvers/yup";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@ui/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@ui/modal";
import i18next from "i18next";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import * as yup from "yup";
import { CommunitySettingsAdvanced } from "./community-settings-advanced";
import { CommunitySettingsGeneralInfo } from "./community-settings-general-info";

interface Props {
  community: Community;
  onHide: () => void;
}

/** A text that has no `problem`, without the blanks at its ends. */
const text = (problem: (value: string) => string | undefined) =>
  yup
    .string()
    .trim()
    .default("")
    .test("fits", (value, { createError }) => {
      const message = problem(value);
      return message ? createError({ message }) : true;
    });

const form = yup.object({
  title: text(communityTitleProblem),
  about: text(communityAboutProblem),
  lang: yup.string().required(i18next.t("validation.required")).trim(),
  description: text(communityTextProblem),
  rules: text(communityTextProblem),
  nsfw: yup.boolean().required(i18next.t("validation.required")),
  // Looked at when the owner of the community saves: nobody else can change or send them.
  defaultBeneficiaryUsername: yup.string(),
  defaultBeneficiaryReward: yup.mixed<number | string>()
});

export function CommunitySettingsDialog({ onHide, community }: Props) {
  const { activeUser } = useActiveAccount();

  const router = useRouter();
  const methods = useForm({
    resolver: yupResolver(form),
    defaultValues: {
      title: community.title,
      about: community.about,
      description: community.description,
      lang: community.lang,
      rules: community.flag_text,
      nsfw: community.is_nsfw,
      defaultBeneficiaryReward: 5
    }
  });

  const { data: communityOwnerAccount } = useQuery(getAccountFullQueryOptions(community.name));

  const { mutateAsync: updateAccount } = useAccountUpdate(
    activeUser?.username ?? "",
    getSdkAuthContext(getUser(activeUser?.username ?? ""))
  );
  const { mutateAsync: updateCommunity, isPending } = useUpdateCommunity(community.name);
  const queryClient = useQueryClient();
  const [isChecking, setIsChecking] = useState(false);

  const storedBeneficiary = useMemo(() => {
    try {
      const meta = JSON.parse(communityOwnerAccount?.posting_json_metadata || "{}");
      return (meta?.profile ?? meta)?.beneficiary;
    } catch {
      // Account may have invalid posting_json_metadata
      return undefined;
    }
  }, [communityOwnerAccount]);

  useEffect(() => {
    const weight = normalizeBeneficiaryWeight(storedBeneficiary?.weight);

    if (typeof storedBeneficiary?.account === "string") {
      methods.setValue("defaultBeneficiaryUsername", storedBeneficiary.account);
    }

    if (weight !== undefined) {
      methods.setValue("defaultBeneficiaryReward", weight / 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedBeneficiary]);

  /** Says at the field what is wrong with the default beneficiary. */
  const isBeneficiaryFine = async (name: string, percent: number) => {
    if (!isValidAccountName(name)) {
      const message = i18next.t("validation.invalid-account-name");
      methods.setError("defaultBeneficiaryUsername", { message });
      return false;
    }
    if (!(percent >= 1 && percent <= 100)) {
      methods.setError("defaultBeneficiaryReward", { message: i18next.t("validation.percent") });
      return false;
    }
    if (name === storedBeneficiary?.account) return true;

    setIsChecking(true);
    try {
      if (await accountExists(queryClient, name)) return true;
      const message = i18next.t("validation.account-not-found");
      methods.setError("defaultBeneficiaryUsername", { message });
    } catch (e) {
      error(...formatError(e));
    } finally {
      setIsChecking(false);
    }
    return false;
  };

  const onSubmit = methods.handleSubmit(
    async ({
      title,
      about,
      description,
      lang,
      rules,
      nsfw,
      defaultBeneficiaryReward,
      defaultBeneficiaryUsername
    }) => {
      // Only owner can update the beneficiaries settings because this setting is storing in account itself
      const isOwner = activeUser?.username === community.name;
      const name = normalizeAccountName(defaultBeneficiaryUsername);
      const percent = Number(defaultBeneficiaryReward);
      if (isOwner && name && !(await isBeneficiaryFine(name, percent))) return;

      await updateCommunity({
        payload: {
          title,
          about,
          description,
          lang,
          flag_text: rules,
          is_nsfw: nsfw
        }
      });

      // An emptied name takes away what is stored
      if (isOwner && (name || Object.keys(storedBeneficiary ?? {}).length > 0)) {
        try {
          await updateAccount({
            profile: {
              beneficiary: name ? { account: name, weight: Math.round(percent * 100) } : undefined
            }
          });
        } catch (e) {
          error(...formatError(e));
          return;
        }
      }

      onHide();
      setTimeout(() => router.refresh(), 3000);
    }
  );

  return (
    <Modal
      show={true}
      centered={true}
      onHide={onHide}
      className="community-settings-dialog"
      size="lg"
    >
      <FormProvider {...methods}>
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <ModalHeader closeButton={true}>
            {i18next.t("community-settings.dialog-title")}
          </ModalHeader>
          <ModalBody className="!p-0">
            <div className="community-settings-dialog-content">
              <div className="flex flex-col gap-4">
                <CommunitySettingsGeneralInfo />

                <div className="border-b border-[--border-color] w-full" />

                <CommunitySettingsAdvanced />
                <ModalFooter className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={isPending || isChecking}
                    isLoading={isPending || isChecking}
                  >
                    {i18next.t("g.save")}
                  </Button>
                </ModalFooter>
              </div>
            </div>
          </ModalBody>
        </form>
      </FormProvider>
    </Modal>
  );
}
