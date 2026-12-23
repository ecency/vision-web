import React, { useEffect } from "react";
import useLatest from "react-use/lib/useLatest";
import { Spinner } from "@ui/spinner";
import { Button } from "@ui/button";
import { refreshSvg } from "@ui/svg";
import i18next from "i18next";

interface Props {
  onReload: () => void;
  isReloading: boolean;
  updateDataInterval: number;
}

export const DeckHeaderReloading = ({ isReloading, onReload, updateDataInterval }: Props) => {
  // Not while the last reload is running: its older answer could come after that of the next one.
  const reload = useLatest(isReloading ? undefined : onReload);

  useEffect(() => {
    const id = setInterval(() => reload.current?.(), updateDataInterval);
    return () => clearInterval(id);
  }, [updateDataInterval]);

  return (
    <Button
      appearance="link"
      size="sm"
      onClick={onReload}
      disabled={isReloading}
      icon={isReloading ? <Spinner className="size-4" /> : refreshSvg}
      iconPlacement="left"
    >
      {i18next.t("decks.reload")}
    </Button>
  );
};
