import React, { useCallback, useId, useState } from "react";
import { FormControl, InputGroup } from "@ui/input";
import { Button } from "@ui/button";
import { Form } from "@ui/form";
import i18next from "i18next";
import { error, LinearProgress, UserAvatar } from "@/features/shared";
import { arrowRightSvg } from "@ui/svg";
import { formatError } from "@/api/format-error";
import { useDelegateRcMutation } from "@/api/sdk-mutations";
import {
  getAccountFullQueryOptions,
  getAccountRcQueryOptions,
  getBadActorsQueryOptions
} from "@ecency/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounce } from "react-use";
import { getDelegatableRc, parseDelegatees, rcDelegationDelta } from "./delegatable-rc";

export const ResourceCreditsDelegation = (props: any) => {
  const { activeUser, hideDelegation, toFromList, amountFromList, delegateeData } = props;
  const queryClient = useQueryClient();
  // The RC being delegated is the signer's own, so the balance and the limit
  // come from the logged in account, whichever profile the dialog opened on.
  // Only own RC can be delegated, never RC received from others (#2075).
  const { data: delegatableRc } = useQuery({
    ...getAccountRcQueryOptions(activeUser.username),
    select: (accounts) => (accounts.length ? getDelegatableRc(accounts[0]) : undefined)
  });
  const { data: badActors } = useQuery(getBadActorsQueryOptions());
  const { mutateAsync: delegateRc } = useDelegateRcMutation();

  const [to, setTo] = useState<string>(toFromList || "");
  const [amount, setAmount] = useState<any>(amountFromList || "");
  const [inProgress, setInProgress] = useState<boolean>(false);
  const [step, setStep] = useState<any>(1);
  const amountErrorId = useId();
  const [toError, setToError] = useState<string>("");
  const [toWarning, setToWarning] = useState<string>("");
  const [toData, setToData] = useState<any>(delegateeData || "");

  // hived takes `amount` for EVERY delegatee of a comma separated list, less
  // what is already delegated to each: changing an existing delegation only
  // needs the difference. The existing amount is known for the delegation
  // being edited from the list.
  const overLimit = (() => {
    if (delegatableRc === undefined) return false;
    const delegatees = parseDelegatees(to);
    const existing: Record<string, number> = toFromList
      ? { [toFromList]: Number(amountFromList) || 0 }
      : {};
    return (
      rcDelegationDelta(Number(amount), delegatees.length ? delegatees : [""], existing) >
      delegatableRc
    );
  })();
  // Derived from the current amount, recipients and balance, so it follows an RC
  // refresh too (#2088): the minimum below 5B RC, the limit above it.
  const amountError =
    amount === "" || amount === "0"
      ? ""
      : Number(amount) < 5000000000
        ? i18next.t("rc-info.minimum-rc-error")
        : overLimit
          ? i18next.t("rc-info.insufficient-rc-error")
          : "";

  const toChanged = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setInProgress(true);
    setTo(value);
  };

  const amountChanged = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setAmount(e.target.value);
  };

  const next = () => {
    setInProgress(false);
    setStep(2);
  };

  const back = () => {
    setStep(1);
  };

  const signTransaction = async () => {
    setInProgress(true);
    try {
      await delegateRc({ to, maxRc: `${amount}` });
      hideDelegation();
    } catch (e) {
      error(...formatError(e));
    } finally {
      setInProgress(false);
    }
  };

  // A recipient must be entered: `toData` survives clearing the field.
  const canSubmit =
    !!to &&
    (toData || delegateeData) &&
    !toError &&
    !inProgress &&
    !amountError &&
    !!amount &&
    (Number(amount) === 0 || Number(amount) >= 5000000000) &&
    delegatableRc !== undefined &&
    !overLimit;

  const handleTo = useCallback(async (value: string) => {
    if (!value) {
      setToWarning("");
      setToError("");
      setToData(null);
      setInProgress(false);
      return;
    }

    if (badActors?.has(value.toLowerCase())) {
      setToWarning(i18next.t("transfer.to-bad-actor"));
    } else {
      setToWarning("");
    }
    setToData(null);

    if (value.includes(",")) {
      const hasNames = parseDelegatees(value).length > 0;
      setToData(hasNames ? value : null);
      setToError(hasNames ? "" : i18next.t("transfer.to-not-found"));
      setInProgress(false);
      return;
    } else {
      setInProgress(true);

      try {
        const resp = await queryClient.fetchQuery(
          getAccountFullQueryOptions(value)
        );
        if (resp) {
          setToError("");
          setToData(resp);
        } else {
          setToError(i18next.t("transfer.to-not-found"));
        }
      } catch (e) {
        error(...formatError(e));
      } finally {
        setInProgress(false);
      }
    }
  }, [badActors, queryClient]);

  useDebounce(() => handleTo(to), 3000, [to]);

  const formHeader1 = (
    <div className="transaction-form-header">
      <div className="step-no">1</div>
      <div className="box-titles">
        <div className="main-title">{i18next.t("rc-info.delegate-title")}</div>
        <div className="sub-title">{i18next.t("rc-info.delegate-sub-title")}</div>
      </div>
    </div>
  );

  const formHeader2 = (
    <div className="transaction-form-header">
      <div className="step-no">2</div>
      <div className="box-titles">
        <div className="main-title">{i18next.t("transfer.confirm-title")}</div>
        <div className="sub-title">{i18next.t("transfer.confirm-sub-title")}</div>
      </div>
    </div>
  );

  return (
    <div className="transfer-dialog-content">
      {step === 1 && (
        <div className={`transaction-form ${inProgress ? "in-progress" : ""}`}>
          {formHeader1}
          {inProgress && <LinearProgress />}
          <Form className="transaction-form-body">
            <div className="grid grid-cols-12 mb-4">
              <div className="col-span-12 sm:col-span-2 mt-3">
                <label>{i18next.t("transfer.from")}</label>
              </div>
              <div className="col-span-12 sm:col-span-10">
                <InputGroup prepend="@">
                  <FormControl type="text" value={activeUser.username} readOnly={true} />
                </InputGroup>
              </div>
            </div>

            <div className="grid grid-cols-12 mb-4">
              <div className="col-span-12 sm:col-span-2 mt-3">
                <label>{i18next.t("transfer.to")}</label>
              </div>
              <div className="col-span-12 sm:col-span-10">
                {/* <SuggestionList > */}
                <InputGroup prepend="@">
                  <FormControl
                    type="text"
                    autoFocus={to === ""}
                    placeholder={i18next.t("transfer.to-placeholder")}
                    value={to}
                    onChange={toChanged}
                    className={toError ? "is-invalid" : ""}
                  />
                </InputGroup>
                {/* </SuggestionList> */}

                {toWarning && (
                  <small className="text-warning-default tr-form-text">{toWarning}</small>
                )}
                {toError && <small className="text-red tr-form-text">{toError}</small>}
              </div>
            </div>

            <div className="grid grid-cols-12">
              <div className="col-span-12 sm:col-span-2 mt-3">
                <label>{i18next.t("transfer.amount")}</label>
              </div>
              <div className="col-span-12 sm:col-span-10">
                <InputGroup prepend="#">
                  <FormControl
                    type="text"
                    placeholder={i18next.t("transfer.amount-placeholder")}
                    value={amount}
                    onChange={amountChanged}
                    // The input's invalid style (red border) keys off aria-invalid.
                    aria-invalid={amountError !== ""}
                    aria-describedby={amountError ? amountErrorId : undefined}
                  />
                </InputGroup>
              </div>
            </div>

            {amountError && (
              // Same column as the balance line below.
              <div className="grid grid-cols-12">
                <div className="col-span-12 lg:col-span-10 lg:col-start-3">
                  <small id={amountErrorId} role="alert" className="text-red tr-form-text">
                    {amountError}
                  </small>
                </div>
              </div>
            )}

            <div className="grid grid-cols-12">
              <div className="col-span-12 lg:col-span-10 lg:col-start-3">
                <div className="balance space-3">
                  <span className="balance-label">{i18next.t("rc-info.delegatable-balance")}</span>
                  <span>{delegatableRc === undefined ? "" : `: ${delegatableRc}`}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-12 mb-4">
              <div className="col-span-12 sm:col-span-10 sm:col-start-3">
                <Button disabled={!canSubmit} onClick={next}>
                  {i18next.t("g.next")}
                </Button>
              </div>
            </div>
          </Form>
        </div>
      )}

      {step === 2 && (
        <div className="transaction-form">
          {formHeader2}
          <div className="transaction-form-body">
            <div className="confirmation">
              <div className="confirm-title">Delegate</div>
              <div className="users">
                <div className="from-user">
                  <UserAvatar username={activeUser.username} size="large" />
                </div>
                {
                  <>
                    <div className="arrow">{arrowRightSvg}</div>
                    <div className="to-user">
                      <UserAvatar username={to} size="large" />
                    </div>
                  </>
                }
              </div>
              <div className="amount">{amount} RC</div>
            </div>
            <div className="flex justify-center">
              <Button appearance="secondary" outline={true} disabled={inProgress} onClick={back}>
                {i18next.t("g.back")}
              </Button>
              <span className="hr-6px-btn-spacer" />
              <Button disabled={inProgress} onClick={signTransaction}>
                {i18next.t("transfer.confirm")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
