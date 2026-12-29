import { Button } from "@ui/button";
import i18next from "i18next";

interface Props {
  onRetry: () => void;
}

/** In place of the rows of a list that could not be loaded. */
export function ListLoadError({ onRetry }: Props) {
  return (
    <div className="flex flex-col items-center gap-4 py-8" role="alert">
      <div className="text-gray-600 dark:text-gray-400">{i18next.t("g.list-load-failed")}</div>
      <Button size="sm" onClick={() => onRetry()}>
        {i18next.t("g.try-again")}
      </Button>
    </div>
  );
}
