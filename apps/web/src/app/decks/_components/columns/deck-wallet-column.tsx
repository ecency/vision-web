import React, { useContext, useMemo } from "react";
import { UserDeckGridItem } from "../types";
import { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { GenericDeckWithDataColumn } from "./generic-deck-with-data-column";
import { ShortListItemSkeleton } from "./deck-items";
import { DeckGridContext } from "../deck-manager";
import { DeckContentTypeColumnSettings } from "./deck-column-settings/deck-content-type-column-settings";
import { WALLET_CONTENT_TYPES } from "../consts";
import { Transaction } from "@/entities";
import {
  ACCOUNT_OPERATION_GROUPS,
  getDynamicPropsQueryOptions,
  getTransactionsInfiniteQueryOptions,
  type OperationGroup
} from "@ecency/sdk";
import i18next from "i18next";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { TransactionRow } from "@/features/shared/transactions";

interface Props {
  id: string;
  settings: UserDeckGridItem["settings"];
  draggable?: DraggableProvidedDragHandleProps | null;
}

// The balance is a column of its own.
const HISTORY_TYPES = WALLET_CONTENT_TYPES.filter(({ type }) => type !== "balance");
const historyGroup = (contentType: string) =>
  // Without a group it is everything.
  (contentType in ACCOUNT_OPERATION_GROUPS ? contentType : "") as OperationGroup | "";

export const DeckWalletColumn = ({ id, settings, draggable }: Props) => {
  const { data: dynamicProps } = useQuery(getDynamicPropsQueryOptions());
  const { data, isFetched, isRefetching, refetch } = useInfiniteQuery(
    getTransactionsInfiniteQueryOptions(settings.username, 20, historyGroup(settings.contentType))
  );

  const dataFlow = useMemo(
    () =>
      (data?.pages ?? []).flatMap(({ entries }) =>
        entries.map((transaction) => ({
          ...transaction,
          id: `${transaction.num}-${transaction.type}`
        }))
      ),
    [data]
  );

  const { updateColumnIntervalMs } = useContext(DeckGridContext);

  return (
    <GenericDeckWithDataColumn
      id={id}
      draggable={draggable}
      header={{
        title: "@" + settings.username.toLowerCase(),
        subtitle: i18next.t("decks.wallet"),
        icon: null,
        updateIntervalMs: settings.updateIntervalMs,
        setUpdateIntervalMs: (v) => updateColumnIntervalMs(id, v),
        additionalSettings: (
          <DeckContentTypeColumnSettings
            title={i18next.t("decks.columns.filters")}
            contentTypes={HISTORY_TYPES}
            settings={settings}
            id={id}
          />
        )
      }}
      data={dataFlow}
      listId={settings.contentType}
      isReloading={isRefetching}
      isFirstLoaded={isFetched}
      onReload={() => refetch()}
      skeletonItem={<ShortListItemSkeleton />}
    >
      {(item: Transaction, measure: any, index: number) => (
        <TransactionRow transaction={item} onMounted={measure} />
      )}
    </GenericDeckWithDataColumn>
  );
};
