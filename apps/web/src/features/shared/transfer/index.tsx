"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "@ui/modal";
import i18next from "i18next";
import { TransferStep1 } from "@/features/shared/transfer/transfer-step-1";
import {
  TransferSharedStateContext,
  useTransferSharedState
} from "@/features/shared/transfer/transfer-shared-state";
import { Account } from "@/entities";
import { TransferStep2 } from "@/features/shared/transfer/transfer-step-2";
import { TransferStep4 } from "@/features/shared/transfer/transfer-step-4";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { withFeatureFlag } from "@/core/react-query";
import { getPointsQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";

export type TransferMode =
  | "transfer"
  | "transfer-saving"
  | "withdraw-saving"
  | "convert"
  | "power-up"
  | "power-down"
  | "delegate"
  | "undelegate"
  | "stake"
  | "unstake"
  | "claim-interest";
export type TransferAsset = "HIVE" | "HBD" | "HP" | "POINT" | string;

interface Props {
  mode: TransferMode;
  asset: TransferAsset;
  to?: string;
  amount?: string;
  memo?: string;
  onHide: () => void;
  handleClickAway?: () => void;
  account?: Account;
}

function TransferC({ onHide, handleClickAway, account }: Props) {
  const { activeUser, refetch: refetchAccount } = useActiveAccount();
  const { step, asset, mode } = useTransferSharedState();

  const { refetch } = useQuery(
    withFeatureFlag(
      ({ visionFeatures }) => visionFeatures.points.enabled,
      getPointsQueryOptions(activeUser?.username)
    )
  );

  const titleLngKey = useMemo(
    () =>
      mode === "transfer" && asset === "POINT"
        ? i18next.t("transfer-title-point")
        : `${mode}-title`,
    [mode, asset]
  );

  useEffect(() => {
    refetch();
    refetchAccount();
  }, [refetch, refetchAccount]);

  return (
    <Modal
      show={true}
      centered={true}
      onHide={onHide}
      className="transfer-dialog"
      size="lg"
      aria-label={i18next.t(`transfer.${titleLngKey}`)}
    >
      <ModalHeader thin={true} closeButton={true} />
      <ModalBody>
        <div className="transfer-dialog-content">
          {step === 1 && <TransferStep1 titleLngKey={titleLngKey} />}
          {step === 2 && <TransferStep2 titleLngKey={titleLngKey} />}
          {step === 3 && (
            <TransferStep4
              account={account}
              onFinish={() => {
                onHide();
                handleClickAway?.();
              }}
            />
          )}
        </div>
      </ModalBody>
    </Modal>
  );
}

export function Transfer(props: Props) {
  const [memo, setMemo] = useState(props.memo ?? "");
  const [step, setStep] = useState(1);
  const [to, setTo] = useState(props.to ?? "");
  const [mode, setMode] = useState(props.mode);
  // The smallest amount a transfer takes, unless the caller passes one (a tip
  // default); an existing delegation fills it in delegate mode (#2123).
  const [amount, setAmount] = useState(props.amount ?? "0.001");
  const [exchangeWarning, setExchangeWarning] = useState("");
  const [inProgress, setInProgress] = useState(false);
  const [asset, setAsset] = useState(props.asset);
  const [amountError, setAmountError] = useState("");
  const [memoError, setMemoError] = useState("");
  // The amount the dialog filled in itself (an existing delegation), kept
  // here because step 1 unmounts on Next.
  const [autoFilledAmount, setAutoFilledAmount] = useState<string | null>(null);
  // Set by the user's own edits only, so a typed amount (even "0.001") is
  // never taken for the default and replaced.
  const [amountEdited, setAmountEdited] = useState(false);

  return (
    <TransferSharedStateContext.Provider
      value={{
        memo,
        setMemo,
        step,
        setStep,
        to,
        setTo,
        mode,
        setMode,
        asset,
        setAsset,
        amount,
        setAmount,
        exchangeWarning,
        setExchangeWarning,
        inProgress,
        setInProgress,
        amountError,
        setMemoError,
        memoError,
        setAmountError,
        autoFilledAmount,
        setAutoFilledAmount,
        amountEdited,
        setAmountEdited,
        reset: useCallback(() => {
          setStep(1);
          setAutoFilledAmount(null);
          setAmountEdited(false);
          setMemo(props.memo ?? "");
          setMemoError("");
          setTo(props.to ?? "");
          setAmount(props.amount ?? "0.001");
          setMode(props.mode);
        }, [props.amount, props.memo, props.mode, props.to])
      }}
    >
      <TransferC {...props} />
    </TransferSharedStateContext.Provider>
  );
}
