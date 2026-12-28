import { withFeatureFlag } from "@/core/react-query";
import { getPointsQueryOptions, getPromotePriceQueryOptions, getSearchPathQueryOptions } from "@ecency/sdk";
import { getAccessToken } from "@/utils";
import { useQuery } from "@tanstack/react-query";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { EntryListItem, SuggestionList } from "@/features/shared";
import { PointsTopupCta } from "@/features/shared/points-topup-cta";
import { Button, FormControl } from "@/features/ui";
import { UilTrashAlt } from "@tooni/iconscout-unicons-react";
import clsx from "clsx";
import i18next from "i18next";
import { useMemo, useState } from "react";
import { useDebounce } from "react-use";
import { useActiveAccount } from "@/core/hooks/use-active-account";

interface Props {
  onSuccess: (path: string, duration: number) => void;
  isPending?: boolean;
}

export function PromotePostSetup({ onSuccess, isPending }: Props) {
  const { activeUser } = useActiveAccount();

  const [path, setPath] = useState(activeUser ? `${activeUser.username}/` : "");
  const [debouncedPath, setDebouncedPath] = useState("");
  const [selectedDuration, setSelectedDuration] = useState(7);

  const [author, permlink] = useMemo(() => debouncedPath.split("/"), [debouncedPath]);
  const isWholePath = /^[^/]+\/[^/]+$/.test(path);

  const accessToken = activeUser ? (getAccessToken(activeUser.username) ?? "") : "";

  const { data: activeUserPoints, isPending: isPointsPending } = useQuery(
    withFeatureFlag(
      ({ visionFeatures }) => visionFeatures.points.enabled,
      getPointsQueryOptions(activeUser?.username)
    )
  );
  const { data: prices, isLoading: isPricesLoading } = useQuery({
    ...getPromotePriceQueryOptions(accessToken),
    select: (data) => data.sort((a, b) => a.duration - b.duration)
  });
  const { data: paths } = useQuery(getSearchPathQueryOptions(debouncedPath));
  const { data: entry } = useQuery(EcencyEntriesCacheManagement.getEntryQueryByPath(
    author,
    permlink
  ));

  const selectedPrice = useMemo(
    () => prices?.find((p) => p.duration === selectedDuration)?.price,
    [prices, selectedDuration]
  );

  const isAmountMoreThanBalance = useMemo(() => {
    if (activeUserPoints && selectedPrice != null) {
      return +activeUserPoints?.points < selectedPrice;
    }
    return false;
  }, [activeUserPoints, selectedPrice]);

  useDebounce(() => setDebouncedPath(path), 500, [path]);

  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <div className="opacity-50">{i18next.t("redeem-common.balance")}:</div>
        <div className="text-blue-dark-sky">
          {isPointsPending ? "..." : `${activeUserPoints?.points ?? "0"} POINTS`}
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-4">
        <div>
          <SuggestionList items={paths ?? []} renderer={(i) => i} onSelect={(v) => setPath(v)}>
            <FormControl
              type="text"
              value={path}
              onChange={(e) => setPath(e.target.value.trim().replace(/@/g, "").replace(/%40/g, ""))}
              placeholder={i18next.t("redeem-common.post-placeholder")}
              disabled={isPricesLoading}
            />
          </SuggestionList>
          {!path && <div className="py-2 text-sm opacity-50">{i18next.t("perks.no-post")}</div>}
          {entry && path === debouncedPath && (
            <div className="animate-fade-in-up border border-[--border-color] rounded-xl px-4 mt-2 relative">
              <Button
                appearance="gray"
                size="xs"
                icon={<UilTrashAlt />}
                className="absolute z-10 top-2 right-2"
                onClick={() => setPath("")}
                aria-label={i18next.t("g.clear", { defaultValue: "Clear" })}
              />
              <EntryListItem entry={entry} order={0} />
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4">
          {prices?.map(({ duration, price }) => (
            <button
              type="button"
              key={duration}
              aria-pressed={duration === selectedDuration}
              className={clsx(
                "text-left bg-gray-100 dark:bg-gray-900 border p-2 md:p-4 rounded-xl cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-800",
                duration === selectedDuration ? "border-blue-dark-sky" : "border-[--border-color]"
              )}
              onClick={() => setSelectedDuration(duration)}
            >
              <div>
                {duration} {duration === 1 ? i18next.t("g.day") : i18next.t("g.days")}
              </div>
              <div className="text-blue-dark-sky text-lg font-semibold">{price} POINTS</div>
            </button>
          ))}
        </div>
        <div>
          {isAmountMoreThanBalance && (
            <div className="mt-3">
              <small className="usd-balance bold block text-red">
                {i18next.t("market.more-than-balance")}
              </small>
              <PointsTopupCta
                className="mt-2 inline-block"
                required={selectedPrice}
                available={+(activeUserPoints?.points ?? 0)}
              />
            </div>
          )}
        </div>
        <div className="flex md:col-span-2 justify-end">
          <Button
            size="sm"
            disabled={
              !isWholePath ||
              path !== debouncedPath ||
              selectedPrice == null ||
              isAmountMoreThanBalance ||
              isPending
            }
            isLoading={isPending}
            onClick={() => onSuccess(path, selectedDuration)}
          >
            {i18next.t("g.continue")}
          </Button>
        </div>
      </div>
    </div>
  );
}
