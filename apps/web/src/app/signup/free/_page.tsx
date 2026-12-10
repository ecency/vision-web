"use client";

import { Turnstile, type TurnstileHandle } from "@/features/shared/turnstile";
import { Spinner } from "@ui/spinner";
import { FormControl } from "@ui/input";
import { Button } from "@ui/button";
import { Form } from "@ui/form";
import useDebounce from "react-use/lib/useDebounce";
import { useLocalStorage, useMount } from "react-use";
import { PREFIX } from "@/utils/local-storage";
import React, { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import i18next from "i18next";
import { getAccountsQueryOptions, signUp } from "@ecency/sdk";
import { isUsernameTaken } from "../_components/is-username-taken";
import { error } from "@/features/shared/feedback";
import { getUsernameError, handleInvalid, handleOnInput } from "@/utils";
import { checkSvg } from "@ui/svg";
import { useGlobalStore } from "@/core/global-store";
import { useQueryClient } from "@tanstack/react-query";

// Public Cloudflare Turnstile sitekey for signup (Managed mode). The token is
// verified server-side; the secret never reaches the client.
const TURNSTILE_SITEKEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY || "0x4AAAAAADe6jH7FIi9dBzgR";

// The onboard signup API returns a numeric `code` plus an English `message`.
// Prefer a translated string keyed by code and fall back to the backend message
// (then a generic error) so we never surface a bare numeric code or a raw key.
function resolveSignupError(code?: number | string, message?: string): string {
  const fallback = message || i18next.t("g.server-error");
  return code
    ? i18next.t(`sign-up.error-codes.${code}`, { defaultValue: fallback })
    : fallback;
}

export function FreeSignUp() {
  const toggleUIProp = useGlobalStore((s) => s.toggleUiProp);
  const queryClient = useQueryClient();

  const [lsReferral, setLsReferral] = useLocalStorage<string>(PREFIX + "_referral");

  // The box keeps what was typed and shows it in lower case; every check and the request read
  // the lower-case name. Writing the lowered name back into the box made it differ from what an
  // input method or extension holds, and the two rewrote the field in a loop.
  const [typedUsername, setTypedUsername] = useState("");
  const username = typedUsername.toLowerCase();
  const [usernameError, setUsernameError] = useState("");
  const [referralError, setReferralError] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [referralTouched, setReferralTouched] = useState(false);

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [typedReferral, setTypedReferral] = useState("");
  const referral = typedReferral.toLowerCase();
  const [lockReferral, setLockReferral] = useState(false);
  const [inProgress, setInProgress] = useState(false);
  const [done, setDone] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [isDisabled, setIsDisabled] = useState(false);
  const [registrationError, setRegistrationError] = useState("");

  const form = useRef<HTMLFormElement>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const params = useSearchParams();
  const router = useRouter();

  useMount(() => {
    const referral = params?.get("referral");
    if (referral && typeof referral === "string") {
      setTypedReferral(referral);
      setLockReferral(true);
      setLsReferral(referral);
    } else if (lsReferral && typeof lsReferral === "string") {
      router.push(`/signup/free?referral=${lsReferral}`);
      setTypedReferral(lsReferral);
    }
  });

  useEffect(() => {
    if (!username && !usernameTouched) return;

    const errorMsg = getUsernameError(username);
    setUsernameError(errorMsg || "");
    setIsDisabled(!!errorMsg);
  }, [username, usernameTouched]);

  const latestUsername = useRef(username);
  latestUsername.current = username;

  useDebounce(
    () => {
      if (getUsernameError(username)) return;
      if (username?.length >= 3 && username.length <= 16) {
        // A failed lookup is ignored here; submit checks the name again.
        const checked = username;
        isUsernameTaken(queryClient, checked).then((taken) => {
          // A slow answer for an earlier name must not mark the current one.
          if (taken && latestUsername.current === checked) {
            setUsernameError(i18next.t("sign-up.username-exists"));
            setIsDisabled(true);
          }
        });
      }
    },
    1000,
    [username]
  );

  useEffect(() => {
    if (email.length > 72) {
      setEmailError(i18next.t("sign-up.email-max-length-error"));
    } else {
      setEmailError("");
    }
  }, [email]);

  useEffect(() => {
    setReferralError("");
    setIsDisabled(false);

    if (!referral) {
      return;
    }
    if (referral.length > 16) {
      setReferralError(i18next.t("sign-up.referral-max-length-error"));
      setIsDisabled(true);
    } else {
      referral.split(".").some((item) => {
        if (item.length < 3) {
          setReferralError(i18next.t("sign-up.referral-min-length-error"));
          setIsDisabled(true);
          return true;
        }
        return false;
      });
    }
  }, [referral, referralTouched]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!form.current?.checkValidity()) {
      return;
    }

    // Re-run the account-name rule synchronously. usernameError is set by a
    // debounced effect and the input is only `required`, so a fast type-then-submit
    // (or autofill + Enter) could otherwise carry a chain-invalid name (e.g. a
    // dot-segment under 3 chars like `name.uk`) through to the backend.
    const usernameRuleError = getUsernameError(username);
    if (usernameRuleError) {
      setUsernameError(usernameRuleError);
      return;
    }

    if (usernameError || referralError || emailError) {
      return;
    }

    try {
      const existingAccount = await queryClient.fetchQuery(
        getAccountsQueryOptions([username])
      );
      if (existingAccount.length > 0) {
        setUsernameError(i18next.t("sign-up.username-exists"));
        return;
      }

      if (referral) {
        const referralIsValid = await queryClient.fetchQuery(
          getAccountsQueryOptions([referral])
        );
        if (referralIsValid.length === 0) {
          setReferralError(i18next.t("sign-up.referral-invalid"));
          return;
        }
      }
    } catch {
      error(i18next.t("g.server-error"));
      return;
    }

    setInProgress(true);
    // Start each attempt fresh: clear any prior error so a thrown failure without a
    // code/message (e.g. a network error) can't leave a stale, misleading message
    // on screen while the Turnstile silently resets.
    setRegistrationError("");
    try {
      if (!captchaToken) {
        error(i18next.t("login.captcha-check-required"));
        return;
      }

      const response = await signUp(username, email, referral, captchaToken);
      if (response?.data?.code) {
        setRegistrationError(
          resolveSignupError(
            response.data.code as number,
            response.data.message as string | undefined
          )
        );
        // Turnstile tokens are single-use; drop it and re-challenge so a retry works.
        setCaptchaToken("");
        turnstileRef.current?.reset();
      } else {
        setDone(true);
        setLsReferral(undefined);
      }
    } catch (e) {
      if (e instanceof Error && "data" in e) {
        const errorData = (e as { data?: { code?: number; message?: string } }).data;
        if (errorData?.code || errorData?.message) {
          setRegistrationError(resolveSignupError(errorData?.code, errorData?.message));
        }
      }
      // Token is consumed on a verification attempt; reset for the next try.
      setCaptchaToken("");
      turnstileRef.current?.reset();
    } finally {
      setInProgress(false);
    }
  };


  return (
    <div className="max-w-[500px] mx-auto">
      <div className="reading-surface rounded-2xl p-6 md:p-8">
        <h2 className="text-2xl font-bold mb-2">{i18next.t("signup-options.free.title")}</h2>
        <p className="opacity-60 mb-6">{i18next.t("sign-up.free-account-desc")}</p>

        {done ? (
          <div className="text-center bg-blue-dark-sky-040 rounded-2xl p-6">
            <div className="size-10 mx-auto mb-4 bg-blue-dark-sky rounded-full text-white flex items-center justify-center">
              {checkSvg}
            </div>
            <div className="text-blue-dark-sky">
              <p>{i18next.t("sign-up.success", { email })}</p>
              <p>{i18next.t("sign-up.success-2")}</p>
            </div>
          </div>
        ) : (
          <>
            <Form
              ref={form}
              onSubmit={handleSubmit}
            >
              <div className="mb-4">
                <FormControl
                  type="text"
                  placeholder={i18next.t("sign-up.username")}
                  className="lowercase placeholder:normal-case"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={typedUsername}
                  onChange={(e) => setTypedUsername(e.target.value)}
                  autoFocus={true}
                  required={true}
                  onInvalid={(e: any) => handleInvalid(e, "sign-up.", "validation-username")}
                  aria-invalid={usernameError !== ""}
                  onInput={handleOnInput}
                  onBlur={() => setUsernameTouched(true)}
                />
                <small className="text-red pl-3">{usernameError}</small>
              </div>
              <div className="mb-4">
                <FormControl
                  type="email"
                  placeholder={i18next.t("sign-up.email")}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required={true}
                  onInvalid={(e: any) => handleInvalid(e, "sign-up.", "validation-email")}
                  aria-invalid={emailError !== ""}
                  onInput={handleOnInput}
                />
                <small className="text-red pl-3">{emailError}</small>
              </div>
              <div className="mb-4">
                <FormControl
                  type="text"
                  placeholder={i18next.t("sign-up.ref")}
                  className="lowercase placeholder:normal-case"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={typedReferral}
                  onChange={(e) => setTypedReferral(e.target.value)}
                  disabled={lockReferral}
                  aria-invalid={referralError !== ""}
                  onBlur={() => setReferralTouched(true)}
                />
                <small className="text-red pl-3">{referralError}</small>
              </div>
              <div className="my-4">
                <Turnstile
                  ref={turnstileRef}
                  sitekey={TURNSTILE_SITEKEY}
                  onVerify={setCaptchaToken}
                  onExpire={() => setCaptchaToken("")}
                />
              </div>
              {registrationError && (
                <div className="text-red-020 text-sm mb-4 px-3">{registrationError}</div>
              )}
              <Button
                className="w-full"
                type="submit"
                disabled={
                  inProgress ||
                  !captchaToken ||
                  isDisabled ||
                  !!usernameError ||
                  !!emailError ||
                  !!referralError
                }
                icon={inProgress && <Spinner className="size-3.5" />}
                iconPlacement="left"
              >
                {i18next.t("sign-up.register-free")}
              </Button>
            </Form>
            <div className="text-center mt-4">
              {i18next.t("sign-up.login-text-1")}
              <button type="button" className="pl-1 cursor-pointer" onClick={() => toggleUIProp("login")}>
                {i18next.t("sign-up.login-text-2")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
