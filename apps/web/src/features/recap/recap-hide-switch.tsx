"use client";

import i18next from "i18next";
import React, { useEffect, useState } from "react";
import { Toggle } from "@ui/input/form-controls/toggle";
import { useRecapVisibility } from "./recap-api";

/**
 * "Show on my profile": on means visitors can see the year's recap. The switch
 * shows the saved state, so it flips only after the API confirms; a failed
 * save leaves it as it was and says so. It stays mounted across a save (focus
 * stays on it) and follows `hidden` whenever the owner's answer changes it.
 */
export function RecapHideSwitch({
  username,
  year,
  hidden
}: {
  username: string;
  year: number;
  hidden: boolean;
}) {
  const [confirmed, setConfirmed] = useState<boolean | null>(null);
  useEffect(() => setConfirmed(null), [hidden]);
  const saved = confirmed ?? hidden;
  const [failed, setFailed] = useState(false);
  const [isPending, setPending] = useState(false);
  const save = useRecapVisibility(year, username);

  const change = async (visible: boolean) => {
    setFailed(false);
    setPending(true);
    try {
      setConfirmed((await save(!visible)).hidden);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <Toggle
        type="checkbox"
        checked={!saved}
        disabled={isPending}
        label={i18next.t("recap.show-on-profile")}
        onChange={change}
      />
      {failed && (
        <span role="alert" className="text-sm text-red">
          {i18next.t("recap.hide-failed")}
        </span>
      )}
    </div>
  );
}
