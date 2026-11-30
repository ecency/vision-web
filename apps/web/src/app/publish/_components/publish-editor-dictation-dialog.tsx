"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";
import { withFeatureFlag } from "@/core/react-query";
import { error } from "@/features/shared";
import { PointsTopupCta } from "@/features/shared/points-topup-cta";
import { Button, Modal, ModalBody, ModalFooter, ModalHeader } from "@/features/ui";
import { ensureValidToken } from "@/utils";
import { uuidV4 } from "@/utils/uuid";
import {
  getAiTranscribePriceQueryOptions,
  getPointsQueryOptions,
  useAiTranscribe
} from "@ecency/sdk";
import { UilMicrophone, UilStopCircle } from "@tooni/iconscout-unicons-react";
import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { estimateDictationCost } from "../_hooks/estimate-dictation-cost";
import { DictationAuth, tokenForUser } from "../_hooks/dictation-auth";
import { nextRetryAction } from "../_hooks/dictation-retry";
import { runDictationSubmit } from "../_hooks/run-dictation-submit";
import { useDictationRecorder } from "../_hooks/use-dictation-recorder";

interface Props {
  show: boolean;
  setShow: (v: boolean) => void;
  onInsert: (text: string) => void;
}

function formatClock(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function PublishEditorDictationDialog({ show, setShow, onInsert }: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;

  // Resolved rather than read straight from storage: an already-expired session
  // would otherwise fail the pricing query, and since recording is gated on pricing
  // the user could never start at all. Refreshing here fixes both this and the
  // transcription call below.
  // Stored WITH its owner -- see tokenForUser.
  const [auth, setAuth] = useState<DictationAuth | null>(null);
  // Tracked separately from `token`. A failed refresh leaves the pricing query
  // disabled rather than errored, so without this the dialog would sit on
  // "checking price" forever with nothing for the user to act on.
  const [tokenState, setTokenState] = useState<"pending" | "ready" | "failed">("pending");
  const [tokenAttempt, setTokenAttempt] = useState(0);

  useEffect(() => {
    if (!show || !username) return;
    let cancelled = false;
    setTokenState("pending");
    ensureValidToken(username)
      .then((t) => {
        if (cancelled) return;
        setAuth(t ? { username, token: t } : null);
        setTokenState(t ? "ready" : "failed");
      })
      .catch(() => {
        if (cancelled) return;
        setAuth(null);
        setTokenState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [show, username, tokenAttempt]);

  // Never the previous account's token: an empty string disables the query, which is
  // what we want until a token for THIS user has resolved.
  const token = tokenForUser(auth, username);

  const {
    data: price,
    isLoading: isPriceLoading,
    isError: isPriceError,
    isFetching: isPriceFetching,
    refetch: refetchPrice
  } = useQuery(getAiTranscribePriceQueryOptions(username, token ?? ""));
  const { data: points } = useQuery(
    withFeatureFlag(
      ({ visionFeatures }) => visionFeatures.points.enabled,
      getPointsQueryOptions(username)
    )
  );

  const { mutateAsync: transcribe } = useAiTranscribe(username, token ?? "");

  // Covers the WHOLE submit, including the token refresh that precedes the request.
  // isPending from the mutation only turns true once transcribe() is called, which
  // left a window where the dialog was closable but the paid call still went out.
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Segments inserted this session: tells the user their words landed even though
  // the dialog never closed, and switches the button to "Record more".
  const [segments, setSegments] = useState(0);
  // Guards the auto-submit effect against firing twice for the same recording.
  const submittedForRef = useRef<Blob | null>(null);
  // Set after ANY failed submission. The blob guard above stops the effect retrying
  // on its own (which would loop), so without an explicit action the audio would be
  // stranded -- and if the server charged a request whose response was lost, the
  // retained idempotency key can replay that transcript for free.
  const [needsRetry, setNeedsRetry] = useState(false);

  const maxSeconds = price?.max_seconds ?? 300;
  const { state, seconds, result, start, stop, reset } = useDictationRecorder({ maxSeconds });

  // One key per recording, held across retries. Regenerating it on a retry would
  // defeat the server-side dedupe in the exact case it exists for: an upload that
  // landed but whose response was lost, which would then be charged twice.
  const idempotencyKeyRef = useRef<string | null>(null);

  // Set only from a server 402. The client balance can be stale (or the free
  // allowance already spent elsewhere), so the cached comparison below is not
  // enough on its own to decide whether to offer a top-up.
  const [serverRejectedForPoints, setServerRejectedForPoints] = useState(false);
  const [pendingCost, setPendingCost] = useState(0);

  // Pricing is never guessed. Falling back to hardcoded numbers while the query is
  // in flight would quote a price the server has not agreed to, and the user pays
  // the server's number, not ours.
  const unitSeconds = price?.unit_seconds ?? 0;
  const unitCost = price?.unit_cost ?? 0;
  const freeRemaining = price?.free_remaining ?? 0;
  const isPriceReady = tokenState === "ready" && !!token && !!price && !isPriceLoading && !isPriceError;
  // Either failure blocks the same thing (recording), so they share one retry.
  const hasBlockingError = tokenState === "failed" || isPriceError;

  const estimatedCost = useMemo(
    () =>
      isPriceReady ? estimateDictationCost(seconds, { unitSeconds, unitCost, freeRemaining }) : 0,
    [isPriceReady, seconds, unitSeconds, unitCost, freeRemaining]
  );

  const balance = useMemo(() => {
    if (!points?.points) return 0;
    return parseFloat(String(points.points).replace(/,/g, ""));
  }, [points]);

  const cannotAfford = serverRejectedForPoints || (estimatedCost > 0 && balance < estimatedCost);

  // Flipped on close so a response that lands afterwards cannot edit the draft
  // behind the user's back. The request itself cannot be recalled once sent.
  const closedRef = useRef(false);

  const close = useCallback(() => {
    closedRef.current = true;
    reset();
    idempotencyKeyRef.current = null;
    setPendingCost(0);
    setServerRejectedForPoints(false);
    setShow(false);
  }, [reset, setShow]);

  const submit = useCallback(async () => {
    if (!result || !username || isSubmitting) return;

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = uuidV4();
    }

    setIsSubmitting(true);
    setNeedsRetry(false);
    try {
      // The closure-check ordering lives in runDictationSubmit so it is exercised by
      // tests rather than restated by them. A token is resolved per submit because a
      // recording can run for minutes and the one from open can expire in that time.
      const outcome = await runDictationSubmit({
        ensureToken: () => ensureValidToken(username),
        transcribe: ({ code }) =>
          transcribe({
            audio: result.blob,
            durationMs: result.durationMs,
            fileName: "dictation.webm",
            idempotency_key: idempotencyKeyRef.current!,
            code
          }),
        isClosed: () => closedRef.current
      });

      if (outcome.status === "abandoned") return;
      if (outcome.status === "no-token") {
        error(i18next.t("publish.dictation-failed"));
        // Nothing was sent, so the audio is still good. Without this the blob guard
        // blocks auto-retry and no button appears -- the recording is stranded.
        setNeedsRetry(true);
        return;
      }

      const response = outcome.response;

      if (!response.text.trim()) {
        // A silent or unintelligible clip still costs Points, so say so plainly
        // rather than resetting as though it had worked.
        error(i18next.t("publish.dictation-empty"));
        // Deliberately NOT a retry: the request succeeded and was charged, so
        // replaying the same key would return the same empty transcript. Clear the
        // recorder instead, so the only useful action -- recording again -- is the
        // one that is available.
        idempotencyKeyRef.current = null;
        reset();
        return;
      }

      onInsert(response.text);
      // Stay open with a clean recorder rather than closing: the point of
      // transcribing on stop is that someone can keep dictating without reopening
      // the dialog between paragraphs.
      setSegments((n) => n + 1);
      idempotencyKeyRef.current = null;
      // Clear the rejection state as well. Leaving it set kept the top-up CTA on
      // screen after a successful top-up-and-retry, and -- worse -- kept
      // cannotAfford true, so every later recording silently skipped auto-submit.
      setServerRejectedForPoints(false);
      setPendingCost(0);
      setNeedsRetry(false);
      reset();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (closedRef.current) return;
      if (status === 402) {
        setServerRejectedForPoints(true);
        setPendingCost((e as { data?: { required?: number } }).data?.required ?? estimatedCost);
        error(i18next.t("publish.dictation-insufficient-points"));
      } else if (status === 429) {
        error(i18next.t("publish.dictation-rate-limited"));
      } else if (status === 400) {
        error(i18next.t("publish.dictation-too-long"));
      } else {
        error(i18next.t("publish.dictation-failed"));
      }
      // The key and the recording are both kept so Retry replays rather than
      // re-charging, and so a lost response can still be recovered.
      setNeedsRetry(true);
    } finally {
      setIsSubmitting(false);
    }
  }, [result, username, isSubmitting, transcribe, onInsert, reset, estimatedCost]);

  // Transcribe as soon as recording stops. Keyed on the blob so a re-render cannot
  // fire a second paid request for the same audio.
  //
  // Skipped when the client already knows the balance is short: firing anyway would
  // spend a round trip to be told what we can see, and leave the user staring at a
  // spinner before the top-up prompt they actually need.
  useEffect(() => {
    // isPriceFetching matters as much as isPriceReady: a successful transcription
    // invalidates free_remaining, and that refetch is async while "Record more" is
    // already enabled. Submitting mid-refresh would price the clip against a spent
    // free allowance -- quoting zero and charging anyway.
    if (
      state === "stopped" &&
      result &&
      isPriceReady &&
      !isPriceFetching &&
      !cannotAfford &&
      submittedForRef.current !== result.blob
    ) {
      submittedForRef.current = result.blob;
      submit();
    }
  }, [state, result, isPriceReady, isPriceFetching, cannotAfford, submit]);

  // A fresh recording is a different operation, so it gets a fresh key.
  useEffect(() => {
    if (state === "recording") {
      idempotencyKeyRef.current = null;
    }
  }, [state]);

  useEffect(() => {
    if (show) {
      closedRef.current = false;
      submittedForRef.current = null;
      setSegments(0);
    }
  }, [show]);

  // Unmount (navigating away) never runs close(), so without this an in-flight
  // response could still edit the draft of a page the user has left.
  useEffect(
    () => () => {
      closedRef.current = true;
    },
    []
  );

  return (
    <Modal
      show={show}
      onHide={() => {
        // Points are charged the moment the request lands, so dismissing mid-flight
        // would pay for a transcript and throw it away.
        if (!isSubmitting) {
          close();
        }
      }}
      centered={true}
      // Without this the Modal hides itself on Escape or a backdrop click before
      // asking onHide, so the guard above never held: the dialog vanished mid-request
      // while the parent still had it open, with no way back to its Retry.
      dismissViaOnHide={true}
    >
      <ModalHeader closeButton={!isSubmitting}>{i18next.t("publish.dictation")}</ModalHeader>
      <ModalBody>
        {state === "denied" && (
          <div className="text-sm text-red mb-4">{i18next.t("publish.dictation-denied")}</div>
        )}

        {hasBlockingError && (
          <div className="flex flex-col items-start gap-2 mb-4">
            <div className="text-sm text-red">
              {tokenState === "failed"
                ? i18next.t("publish.dictation-session-error")
                : i18next.t("publish.dictation-price-error")}
            </div>
            <Button
              size="xs"
              appearance="gray"
              onClick={() => {
                // Never both: retrying pricing without a token fires an
                // unauthenticated request whose error then outlives the fix.
                const action = nextRetryAction(tokenState, isPriceError);
                if (action === "resolve-token") {
                  setTokenAttempt((n) => n + 1);
                } else if (action === "refetch-price") {
                  refetchPrice();
                }
              }}
            >
              {i18next.t("g.try-again")}
            </Button>
          </div>
        )}

        <div className="flex flex-col items-center gap-3 py-4">
          <div className="text-3xl font-mono tabular-nums">{formatClock(seconds)}</div>

          {state === "recording" && (
            <div className="flex items-center gap-2 text-sm text-red">
              <span className="size-2 rounded-full bg-red animate-pulse" aria-hidden />
              {i18next.t("publish.dictation-recording")}
            </div>
          )}

          {/* The rate is only honest BEFORE anything is recorded. estimateDictationCost
              bills a minimum of one unit, so at zero elapsed it renders one unit's
              price -- which sat next to "up to 5 minutes" and read as 15 Points for
              five minutes, when five minutes is 150.

              Once there IS a recording the total is what matters, and that includes
              the stopped state: unlike mobile, web still has a review step, and that
              is the exact moment the user decides whether to spend. Falling back to
              the rate there would replace a 90-second clip's real 45 Points with
              "15 Points per 30 seconds" on the confirm screen. */}
          <div className="text-sm opacity-50">
            {hasBlockingError
              ? ""
              : !isPriceReady
                ? i18next.t("publish.dictation-price-loading")
                : state === "recording"
                  ? estimatedCost > 0
                    ? i18next.t("publish.dictation-cost-running", { n: estimatedCost })
                    : i18next.t("publish.dictation-cost-running-free")
                  : result
                    ? estimatedCost > 0
                      ? i18next.t("publish.dictation-cost-total", { n: estimatedCost })
                      : i18next.t("publish.dictation-cost-running-free")
                    : i18next.t("publish.dictation-rate", {
                        n: unitCost,
                        s: unitSeconds
                      })}
          </div>

          {isPriceReady && state !== "recording" && !result && freeRemaining > 0 && (
            <div className="text-xs opacity-50">
              {i18next.t("publish.dictation-free-remaining", {
                n: freeRemaining,
                s: unitSeconds
              })}
            </div>
          )}

          {isPriceReady && (
            <div className="text-xs opacity-50">
              {i18next.t("publish.dictation-max", { n: Math.floor(maxSeconds / 60) })}
            </div>
          )}
        </div>

        {cannotAfford && (
          <PointsTopupCta required={pendingCost || estimatedCost} available={balance} />
        )}
      </ModalBody>
      <ModalFooter className="flex justify-end gap-2">
        {state === "recording" ? (
          <Button icon={<UilStopCircle />} size="sm" appearance="danger" onClick={stop}>
            {i18next.t("publish.dictation-stop")}
          </Button>
        ) : (
          <Button
            icon={<UilMicrophone />}
            size="sm"
            appearance="gray"
            disabled={state === "requesting" || isSubmitting || !isPriceReady || isPriceFetching}
            onClick={start}
          >
            {segments > 0
              ? i18next.t("publish.dictation-record-more")
              : i18next.t("publish.dictation-start")}
          </Button>
        )}

        {/* Shown when the audio is still waiting to be sent: either the client knew
            the balance was short so auto-submit was skipped, or a submission failed
            and the effect will not retry itself. Without this the recording is
            stranded -- and a paid-but-lost response could never be recovered. */}
        {result && (cannotAfford || needsRetry) && (
          <Button
            size="sm"
            disabled={isSubmitting || !isPriceReady || isPriceFetching}
            onClick={submit}
          >
            {i18next.t(
              needsRetry ? "publish.dictation-retry" : "publish.dictation-transcribe"
            )}
          </Button>
        )}

        <Button size="sm" appearance="gray" disabled={isSubmitting} onClick={close}>
          {i18next.t("publish.dictation-done")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
