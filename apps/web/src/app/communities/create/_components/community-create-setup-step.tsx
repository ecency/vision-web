import { Button } from "@/features/ui";
import { UilExclamationTriangle, UilSpinner } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { CommunityCreateCardLayout } from "./community-create-card-layout";

interface Props {
  /** What is being done, or what failed */
  progress: string;
  isFailed: boolean;
  onRetry: () => void;
}

/** The steps after the community account exists and its fee is paid. */
export function CommunityCreateSetupStep({ progress, isFailed, onRetry }: Props) {
  return (
    <CommunityCreateCardLayout hideTitle={true}>
      <div className="md:py-16 flex flex-col items-center gap-4">
        {isFailed ? (
          <UilExclamationTriangle aria-hidden="true" className="size-12 text-red" />
        ) : (
          <UilSpinner aria-hidden="true" className="animate-spin size-12 text-blue-dark-sky" />
        )}
        <div className={`text-xl ${isFailed ? "" : "text-blue-dark-sky"}`}>{progress}</div>
        {isFailed && (
          <>
            <div role="alert" className="text-gray-600 dark:text-gray-400 text-center max-w-[500px]">
              {i18next.t("communities-create.setup-failed")}
            </div>
            <Button onClick={onRetry}>{i18next.t("g.try-again")}</Button>
          </>
        )}
      </div>
    </CommunityCreateCardLayout>
  );
}
