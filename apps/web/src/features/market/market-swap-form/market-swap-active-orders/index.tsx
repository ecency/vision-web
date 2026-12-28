import React, { useState } from "react";
import { GenericOrderItem } from "./generic-order-item";
import "./index.scss";
import { getOpenOrdersQueryOptions } from "@ecency/sdk";
import i18next from "i18next";
import { BuySellHiveDialog } from "@/features/shared/buy-sell-hive";
import { BuySellHiveTransactionType } from "@/enums";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useQuery } from "@tanstack/react-query";

export const MarketSwapActiveOrders = () => {
  const { activeUser } = useActiveAccount();

  const [cancelingOrder, setCancelingOrder] = useState(0);

  // A swap or a cancelled order invalidates them once it is in a block.
  const { data } = useQuery({
    ...getOpenOrdersQueryOptions(activeUser?.username ?? ""),
    refetchOnMount: true
  });
  const orders = data?.filter((order) => order.orderid.toString().startsWith("9")) ?? [];

  return (
    <>
      {orders.length > 0 && (
        <div className="mb-4">
          <label>
            <small className="font-bold">{i18next.t("market.pending-orders")}</small>
          </label>
          <div className="bg-white rounded-[1rem] market-swap-active-orders">
            {orders.map((order) => (
              <div key={order.id} className="border-b border-[--border-color] pl-4 pr-2 py-3">
                <GenericOrderItem
                  from={order.sell_price.base}
                  to={order.sell_price.quote}
                  createdAt={order.created}
                  onCancel={() => setCancelingOrder(order.orderid)}
                />
              </div>
            ))}
          </div>
        </div>
      )}
      {cancelingOrder > 0 && (
        <BuySellHiveDialog
          type={BuySellHiveTransactionType.Cancel}
          onHide={() => setCancelingOrder(0)}
          orderid={cancelingOrder}
        />
      )}
    </>
  );
};
