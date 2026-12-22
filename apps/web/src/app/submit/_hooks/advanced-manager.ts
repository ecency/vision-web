import useLocalStorage from "react-use/lib/useLocalStorage";
import { useCallback, useMemo, useRef, useState } from "react";
import { Advanced } from "../_types";
import useMount from "react-use/lib/useMount";
import { PREFIX } from "@/utils/local-storage";
import { BeneficiaryRoute, RewardType } from "@/entities";
import { SUBMIT_DESCRIPTION_MAX_LENGTH } from "@/app/submit/_consts";
import { useDraftStorage } from "@/core/hooks/use-draft-storage";
import { NEW_POST_KEYS } from "./new-post-storage";

/** `persist`: whether this is the new post, whose settings are stored between visits. */
export function useAdvancedManager(persist = true) {
  // @deprecated
  const [localAdvanced, setLocalAdvanced, removeLocalAdvanced] = useLocalStorage<Advanced>(
    PREFIX + "local_advanced"
  );

  const [advanced, setAdvanced] = useState(false);
  const [reward, setReward, clearReward] = useDraftStorage<RewardType>(
    persist,
    NEW_POST_KEYS.reward,
    "default"
  );
  const [beneficiaries, setStoredBeneficiaries, clearBeneficiaries] = useDraftStorage<
    BeneficiaryRoute[]
  >(persist, NEW_POST_KEYS.beneficiaries, []);

  // react-use's useLocalStorage memoizes its setter against the state captured
  // on the first render, so a functional update would receive a stale
  // mount-time snapshot and silently drop rows added since mount. Resolve
  // updaters against a ref that always tracks the latest value instead.
  const beneficiariesRef = useRef(beneficiaries ?? []);
  beneficiariesRef.current = beneficiaries ?? [];
  const setBeneficiaries = useCallback(
    (value: BeneficiaryRoute[] | ((prev: BeneficiaryRoute[]) => BeneficiaryRoute[])) => {
      const next = typeof value === "function" ? value(beneficiariesRef.current) : value;
      beneficiariesRef.current = next;
      setStoredBeneficiaries(next);
    },
    [setStoredBeneficiaries]
  );
  const [description, setDescription, clearDescription] = useDraftStorage<string | null>(
    persist,
    NEW_POST_KEYS.description,
    null
  );
  const [schedule, setSchedule, clearSchedule] = useDraftStorage<string | null>(
    persist,
    NEW_POST_KEYS.schedule,
    null
  );
  const [reblogSwitch, setReblogSwitch, clearSetReblogSwitch] = useDraftStorage(
    persist,
    NEW_POST_KEYS.reblog,
    false
  );

  const applyDescription = useCallback(
    (value: string | null) => {
      if (typeof value === "string") {
        setDescription(value.slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH));
      } else {
        setDescription(value);
      }
    },
    [setDescription]
  );

  const hasAdvanced = () =>
    reward !== "default" ||
    (beneficiaries ?? []).length > 0 ||
    schedule !== null ||
    reblogSwitch ||
    (description !== "" && typeof description === "string");

  const getHasAdvanced = useMemo(
    () => hasAdvanced(),
    [reward, beneficiaries, schedule, reblogSwitch, description]
  );

  useMount(() => {
    if (persist && localAdvanced) {
      setReward(localAdvanced.reward);
      setBeneficiaries(localAdvanced.beneficiaries);
      setSchedule(localAdvanced.schedule);
      setReblogSwitch(localAdvanced.reblogSwitch);
      applyDescription(localAdvanced.description);

      removeLocalAdvanced();
    }
  });

  return {
    advanced,
    setAdvanced,
    reward: reward ?? "default",
    setReward,
    beneficiaries: beneficiaries ?? [],
    setBeneficiaries,
    description: description ?? null,
    setDescription: applyDescription,
    schedule: schedule!!,
    setSchedule,
    reblogSwitch: reblogSwitch!!,
    setReblogSwitch,

    hasAdvanced,
    getHasAdvanced,

    clearAdvanced: () => {
      setAdvanced(false);
      clearReward();
      clearBeneficiaries();
      clearDescription();
      clearSetReblogSwitch();
      clearSchedule();
    }
  };
}
