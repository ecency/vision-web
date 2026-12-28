import { MarketAdvancedModeWidget } from "./market-advanced-mode-widget";
import React, { useEffect, useState } from "react";
import { Button } from "@ui/button";
import { Widget } from "@/app/market/advanced/_advanced-mode/types/layout.type";
import { useGlobalStore } from "@/core/global-store";
import { useIsMobile } from "@/features/ui/util/use-is-mobile";
import i18next from "i18next";
import Link from "next/link";
import { HiveBarter } from "@/app/market/_components/hive-barter";
import { useActiveAccount } from "@/core/hooks";
import { OrdersData } from "@/entities";

interface Props {
  buyBalance: string;
  sellBalance: string;
  history: OrdersData | null;
  price: number;
  amount: number;
  widgetTypeChanged: (type: Widget) => void;
  onSuccessTrade: () => void;
}

export const TradingFormWidget = ({
  buyBalance,
  sellBalance,
  history,
  price,
  widgetTypeChanged,
  amount,
  onSuccessTrade
}: Props) => {
  const { username: activeUsername } = useActiveAccount();
  const isMobile = useIsMobile();
  const toggleUIProp = useGlobalStore((s) => s.toggleUiProp);

  // The book comes with its best order first.
  const lowestAsk = Number(history?.asks[0]?.real_price) || 0;
  const highestBid = Number(history?.bids[0]?.real_price) || 0;

  const [loading, setLoading] = useState(false);
  const [buyPeakValue, setBuyPeakValue] = useState(0);
  const [sellPeakValue, setSellPeakValue] = useState(0);
  const [activeTab, setActiveTab] = useState("buy");

  useEffect(() => {
    setBuyPeakValue(price);
    setSellPeakValue(price);
  }, [price]);

  return (
    <MarketAdvancedModeWidget
      type={Widget.TradingForm}
      className="market-advanced-mode-tf-widget"
      title={
        isMobile ? (
          <div className="market-advanced-mode-oo-widget-tabs">
            <div
              className={
                "market-advanced-mode-oo-widget-tab " + (activeTab === "buy" ? "active" : "")
              }
              role="tab"
              tabIndex={0}
              aria-selected={activeTab === "buy"}
              onClick={() => setActiveTab("buy")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActiveTab("buy");
                }
              }}
            >
              Buy
            </div>
            <div
              className={
                "market-advanced-mode-oo-widget-tab " + (activeTab === "sell" ? "active" : "")
              }
              role="tab"
              tabIndex={0}
              aria-selected={activeTab === "sell"}
              onClick={() => setActiveTab("sell")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActiveTab("sell");
                }
              }}
            >
              Sell
            </div>
          </div>
        ) : (
          i18next.t("market.advanced.form")
        )
      }
      widgetTypeChanged={widgetTypeChanged}
    >
      <div>
        {activeUsername ? (
          <div className="market-advanced-mode-trading-form-widget flex">
            {activeTab === "buy" || !isMobile ? (
              <HiveBarter
                prefilledAmount={amount}
                isInline={true}
                type={1}
                available={buyBalance}
                username={activeUsername}
                peakValue={buyPeakValue}
                basePeakValue={lowestAsk}
                loading={loading}
                onClickPeakValue={(v) => {
                  setBuyPeakValue(+v);
                }}
                onTransactionSuccess={() => onSuccessTrade()}
              />
            ) : (
              <></>
            )}
            {activeTab === "sell" || !isMobile ? (
              <HiveBarter
                prefilledAmount={amount}
                isInline={true}
                type={2}
                available={sellBalance}
                username={activeUsername}
                peakValue={sellPeakValue}
                basePeakValue={highestBid}
                loading={loading}
                onClickPeakValue={(v) => {
                  setSellPeakValue(+v);
                }}
                onTransactionSuccess={() => onSuccessTrade()}
              />
            ) : (
              <></>
            )}
          </div>
        ) : (
          <div className="market-advanced-mode-trading-form-login-required-widget">
            <div className="auth-required flex justify-center items-center flex-col">
              <div className="font-bold mb-3">{i18next.t("market.auth-required-title")}</div>
              <div className="mb-3">{i18next.t("market.advanced.trading-form-auth-required")}</div>
              <div className="flex">
                <Button outline={true} className="mr-2" onClick={() => toggleUIProp("login")}>
                  {i18next.t("g.login")}
                </Button>
                <Link href="/signup">
                  <Button>{i18next.t("g.signup")}</Button>
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </MarketAdvancedModeWidget>
  );
};
