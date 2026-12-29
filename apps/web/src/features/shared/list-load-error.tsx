import { Button } from "@ui/button";
import i18next from "i18next";

interface Props {
  onRetry: () => void;
  /** Below rows that are there, when only the next ones could not be loaded. */
  isRest?: boolean;
}

/** In place of the rows of a list that could not be loaded. */
export function ListLoadError({ onRetry, isRest = false }: Props) {
  return (
    <div className="flex flex-col items-center gap-4 py-8" role="alert">
      <div className="text-gray-600 dark:text-gray-400">
        {i18next.t(isRest ? "g.list-rest-load-failed" : "g.list-load-failed")}
      </div>
      <Button size="sm" onClick={() => onRetry()}>
        {i18next.t("g.try-again")}
      </Button>
    </div>
  );
}
