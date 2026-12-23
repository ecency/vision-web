import { useSigningHere } from "@/providers/sdk/unsettled-signing";
import { useGlobalStore } from "@/core/global-store";
import { Alert, Button, Modal, ModalBody, ModalFooter, ModalHeader } from "@/features/ui";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import {
  useSignOperationByHivesigner,
  useSignOperationByKey,
  useSignOperationByKeychain
} from "@ecency/sdk";
import {
  UilArrowLeft,
  UilArrowRight,
  UilCheckCircle,
  UilTimesCircle
} from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useCallback, useEffect, useMemo, useState } from "react";
import { KeyOrHot } from "../key-or-hot";
import { PrivateKey } from "@ecency/sdk";
import { usePathname } from "next/navigation";
import { error } from "../feedback";
import { getSdkAuthContext, getUser } from "@/utils";
import { buildHsCallbackUrl } from "@/utils/hs-callback";

/**
 * What a link in a post may ask to sign. Keys, authorities and recovery are not
 * here: whoever wrote the post chose the values, and those give an account
 * away. Other types are left out until something links to them.
 */
const LINKABLE_OPERATIONS = new Set([
  "vote",
  "comment",
  "comment_options",
  "transfer",
  "transfer_to_vesting",
  "transfer_to_savings",
  "transfer_from_savings",
  "recurrent_transfer",
  "delegate_vesting_shares",
  "withdraw_vesting",
  "account_witness_vote",
  "account_witness_proxy",
  "update_proposal_votes",
  "custom_json",
  "claim_reward_balance",
  "convert",
  "collateralized_convert",
  "limit_order_create",
  "limit_order_cancel",
  "cancel_transfer_from_savings"
]);

interface Props {
  show: boolean;
  onHide: () => void;
  operation: string | undefined;
}

export default function TransactionSigner({ show, onHide, operation }: Props) {
  const { activeUser } = useActiveAccount();
  const toggleUiProp = useGlobalStore((s) => s.toggleUiProp);

  const pathname = usePathname();

  const byKey = useSignOperationByKey(activeUser?.username as string);
  const { mutateAsync: signOperationByKey } = byKey;
  const byKeychain = useSignOperationByKeychain(
    activeUser?.username,
    getSdkAuthContext(getUser(activeUser?.username ?? ""))
  );
  const { mutateAsync: signOperationByKeychain } = byKeychain;
  const { mutateAsync: signOperationByHivesigner } = useSignOperationByHivesigner(
    buildHsCallbackUrl(pathname ?? "/")
  );

  const [step, setStep] = useState<"details" | "sign" | "success" | "failure">("details");

  const { operation: decodedOp, problem } = useMemo(() => {
    try {
      const obj = JSON.parse(atob(operation!));
      const [type, body] = obj;
      if (typeof type !== "string" || !body || typeof body !== "object") {
        return { problem: "broken-hint" };
      }
      if (!LINKABLE_OPERATIONS.has(type)) {
        return { problem: "signer-unsupported" };
      }

      if (body.to) {
        body.from = activeUser?.username;
      }

      return { operation: obj };
    } catch (e) {
      return { problem: "broken-hint" };
    }
  }, [activeUser?.username, operation]);

  const isSigning = useSigningHere(
    (handedOff) => JSON.stringify(handedOff) === JSON.stringify(decodedOp),
    byKey,
    byKeychain
  );

  const handleNextStep = useCallback(() => {
    if (!activeUser) {
      onHide();
      toggleUiProp("login");
      return;
    }

    switch (step) {
      case "details":
        if (!problem) {
          setStep("sign");
        }
        break;
      case "sign":
        setStep("success");
        break;
      default:
        setStep("details");
    }
  }, [activeUser, step, onHide, toggleUiProp, problem]);

  const signByKey = useCallback(
    async (key: PrivateKey) => {
      try {
        await signOperationByKey({
          operation: decodedOp,
          keyOrSeed: key.toString()
        });
        setStep("success");
      } catch (e) {
        error((e as Error).message);
        setStep("failure");
      }
    },
    [decodedOp, signOperationByKey]
  );

  const signByKc = useCallback(async () => {
    try {
      await signOperationByKeychain({ operation: decodedOp });
      setStep("success");
    } catch (e) {
      error((e as Error).message);
      setStep("failure");
    }
  }, [decodedOp, signOperationByKeychain]);

  useEffect(() => {
    if (!show) {
      setStep("details");
    }
  }, [show]);

  return (
    <Modal centered={true} show={show} onHide={onHide}>
      <ModalHeader closeButton={true}>
        <div className="flex items-center gap-2 h-8">
          {step === "sign" && (
            <Button
              icon={<UilArrowLeft />}
              appearance="gray-link"
              size="sm"
              noPadding={true}
              onClick={() => setStep("details")}
              aria-label={i18next.t("g.back", { defaultValue: "Back" })}
            />
          )}
          {!["failure", "success"].includes(step) && i18next.t("transactions.signer-text")}
        </div>
      </ModalHeader>

      <ModalBody>
        {step === "details" && (
          <div className="flex flex-col gap-4">
            {!problem && <Alert appearance="warning">{i18next.t("transactions.signer-warning")}</Alert>}
            <code className="p-2 rounded-xl bg-gray-200 dark:bg-dark-default w-full block max-h-[50vh] overflow-y-auto whitespace-pre-wrap break-all">
              {problem ? i18next.t(`transactions.${problem}`) : JSON.stringify(decodedOp, null, 2)}
            </code>
          </div>
        )}
        {step === "sign" && (
          <KeyOrHot
            onKey={signByKey}
            onKc={signByKc}
            onMetaMask={signByKc}
            onHot={() => signOperationByHivesigner({ operation: decodedOp })}
            inProgress={isSigning}
          />
        )}
        {step === "success" && (
          <div className="flex flex-col gap-2 items-center">
            <UilCheckCircle className="text-green size-12" />
            <div className="font-bold text-green mb-2">{i18next.t("g.success")}</div>
            <div className="opacity-75 text-sm pb-6 text-center">
              {i18next.t("transactions.success-hint")}
            </div>
          </div>
        )}
        {step === "failure" && (
          <div className="flex flex-col gap-2 items-center">
            <UilTimesCircle className="text-red size-12" />
            <div className="font-bold text-red mb-2">{i18next.t("g.error")}</div>
            <div className="opacity-75 text-sm pb-6 text-center">
              {i18next.t("transactions.error-hint")}
            </div>
          </div>
        )}
      </ModalBody>

      {step === "details" && (
        <ModalFooter className="flex justify-end gap-2">
          <>
            <Button size="sm" appearance="gray" onClick={onHide}>
              {i18next.t("g.cancel")}
            </Button>
            <Button
              size="sm"
              icon={<UilArrowRight />}
              onClick={handleNextStep}
              disabled={!!problem}
            >
              {i18next.t("g.continue")}
            </Button>
          </>
        </ModalFooter>
      )}
    </Modal>
  );
}
