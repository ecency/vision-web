import { useSigningHere } from "@/providers/sdk/use-signing-here";
import {
  useCreateCommunityByApi,
  useCreateCommunityByHivesigner,
  useCreateCommunityByKeychain
} from "@/api/mutations";
import { KeyOrHot } from "@/features/shared/key-or-hot";
import { PrivateKey } from "@ecency/sdk";
import { useCallback } from "react";
import { CommunityCreateCardLayout } from "./community-create-card-layout";

interface Props {
  username: string;
  wif: string;
  fee: string | undefined;
  title: string;
  about: string;
  beneficiary?: { account: string; weight: number };
  onSubmit: (code: string) => Promise<void>;
}

export function CommunityCreateSignStep({
  username,
  wif,
  fee,
  title,
  about,
  beneficiary,
  onSubmit
}: Props) {
  const byApi = useCreateCommunityByApi();
  const byKeychain = useCreateCommunityByKeychain();
  const { mutateAsync: submitApi } = byApi;
  const { mutateAsync: submitKc } = byKeychain;
  const isSigning = useSigningHere(([name]) => name === "account_create", byApi, byKeychain);
  const { mutateAsync: submitHs } = useCreateCommunityByHivesigner();

  const onApi = useCallback(
    async (creatorKey: PrivateKey) => {
      const code = await submitApi({ creatorKey, fee: fee!, wif, username });
      await onSubmit(code);
    },
    [fee, submitApi, username, wif, onSubmit]
  );

  const onHs = useCallback(
    () => submitHs({ title, about, beneficiary, fee: fee!, wif, username }),
    [about, beneficiary, fee, submitHs, title, username, wif]
  );

  const onKc = useCallback(async () => {
    const code = await submitKc({ username, wif, fee: fee! });
    await onSubmit(code);
  }, [fee, submitKc, username, wif, onSubmit]);

  return (
    <CommunityCreateCardLayout>
      <KeyOrHot
        inProgress={isSigning}
        onKey={(key) => onApi(key)}
        onKc={() => onKc()}
        onHot={() => onHs()}
        onMetaMask={() => onKc()}
      />
    </CommunityCreateCardLayout>
  );
}
