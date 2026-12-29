import { Button } from "@/features/ui";
import { onlineManager, useMutation } from "@tanstack/react-query";
import i18next from "i18next";
import { useEffect, useRef, useState } from "react";
import { bridgeRoutes, type BridgeEstimate, type BridgeSource } from "./bridge-routes";

class ValueLossWarning extends Error {}

const ethereumSources = ["SOL", "Base", "Arbitrum", "Optimism"] as const;

export function BridgePreview({ from }: { from: "SOL" | "ETH" }) {
  const [selected, setSelected] = useState<(typeof ethereumSources)[number]>("SOL");
  const source = from === "ETH" ? "ETH" : selected;

  return (
    <div className="flex flex-col gap-2">
      {from === "SOL" && (
        <label className="flex flex-col gap-1 text-sm">
          {i18next.t("profile-wallet.external.bridge-source")}
          <select
            className="rounded-lg border border-[--border-color] bg-transparent p-2"
            value={selected}
            onChange={(event) => {
              const next = ethereumSources.find((item) => item === event.target.value);
              if (next) setSelected(next);
            }}
          >
            {ethereumSources.map((item) => (
              <option key={item} value={item}>
                {item === "SOL" ? "Solana (SOL)" : item + " (ETH)"}
              </option>
            ))}
          </select>
        </label>
      )}
      <SourceEstimate key={source} from={source} />
    </div>
  );
}

function SourceEstimate({ from }: { from: BridgeSource }) {
  const route = bridgeRoutes[from];
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const { data, error, isPending, mutate, reset } = useMutation({
    // A queued mutation could start after Receive closes and the wallet changes.
    networkMode: "always",
    retry: false,
    mutationFn: async (): Promise<BridgeEstimate> => {
      if (!onlineManager.isOnline()) throw new Error("Offline");
      const controller = new AbortController();
      pending.current = controller;
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch("/api/wallet/bridge-estimate?from=" + from, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: controller.signal,
          redirect: "error"
        });
        if (response.status === 422 && (await response.json())?.warning === "estimated-value-loss") {
          throw new ValueLossWarning();
        }
        if (!response.ok) throw new Error("Quote unavailable");
        const quote: BridgeEstimate = await response.json();
        if (!Number.isFinite(quote.expiresAt) || quote.expiresAt <= Date.now()) {
          throw new Error("Quote expired");
        }
        return quote;
      } finally {
        clearTimeout(timer);
        if (pending.current === controller) pending.current = null;
      }
    }
  });

  useEffect(() => {
    if (!data) return;
    const timeout = setTimeout(reset, Math.max(0, data.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [data, reset]);

  const input = route.input + " " + route.symbol;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[--border-color] p-3 text-sm">
      <div className="font-semibold">
        {i18next.t("profile-wallet.external.bridge-title", {
          from: from === "ETH" ? "Ethereum" : from === "SOL" ? "Solana" : from,
          to: route.destination === "ETH" ? "Ethereum (ETH)" : "Solana (SOL)"
        })}
      </div>
      <p className="text-gray-600 dark:text-gray-400">
        {i18next.t("profile-wallet.external.bridge-notice")}
      </p>
      <div aria-live="polite">
        {error && (error instanceof ValueLossWarning
          ? i18next.t("profile-wallet.external.bridge-value-loss")
          : i18next.t("profile-wallet.external.bridge-unavailable"))}
        {data && (
          <>
            <dl className="flex flex-col gap-1">
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <dt>{i18next.t("profile-wallet.external.bridge-result", { input })}</dt>
                <dd className="break-all tabular-nums">{data.estimate} {route.destination}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>{i18next.t("profile-wallet.external.bridge-minimum")}</dt>
                <dd className="break-all tabular-nums">{data.minimum} {route.destination}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>{i18next.t("profile-wallet.external.bridge-fee")}</dt>
                <dd className="tabular-nums">{data.fee} {route.symbol}</dd>
              </div>
              {data.extra != null && (
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt>{i18next.t("profile-wallet.external.bridge-extra")}</dt>
                  <dd className="break-all tabular-nums">{data.extra} {route.symbol}</dd>
                </div>
              )}
            </dl>
            {data.extra == null && <p>{i18next.t("profile-wallet.external.bridge-unknown")}</p>}
            <p className="mt-2">{i18next.t("profile-wallet.external.bridge-next")}</p>
          </>
        )}
      </div>
      {data ? (
        <a
          className="font-semibold text-blue-dark-sky underline"
          href={"https://www.bitpont.com" + route.path}
          rel="noopener noreferrer"
          target="_blank"
          onClick={(event) => {
            if (data.expiresAt <= Date.now()) {
              event.preventDefault();
              reset();
            }
          }}
        >
          {i18next.t("profile-wallet.external.bridge-review")}
        </a>
      ) : (
        <Button appearance="secondary" isLoading={isPending} onClick={() => mutate()}>
          {i18next.t("profile-wallet.external.bridge-quote", { input })}
        </Button>
      )}
    </div>
  );
}
