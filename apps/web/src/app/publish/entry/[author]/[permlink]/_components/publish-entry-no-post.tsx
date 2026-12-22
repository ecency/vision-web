import { Button } from "@/features/ui";
import { UilMinusCircle } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePublishState } from "@/app/publish/_hooks";
import { useActiveAccount } from "@/core/hooks/use-active-account";

interface Props {
  /** Why the post cannot be edited, when it is there. */
  hint?: string;
}

export function PublishEntryNoPost({ hint }: Props) {
  const router = useRouter();
  const { clearAll } = usePublishState();

  const { activeUser } = useActiveAccount();
  const profileHref = activeUser ? `/@${activeUser.username}/posts` : "/";

  return (
    <div className="animate-fade-in-up container mx-auto max-w-[800px] py-4 sm:py-6 md:py-8 lg:py-10 xl:py-16">
      <div className="px-2 py-4 sm:px-4 md:p-6 lg:p-12 bg-white rounded-2xl flex flex-col gap-4 md:gap-8 lg:gap-12 xl:gap-16 items-center">
        <div className="flex flex-col items-center justify-center gap-2">
          <UilMinusCircle className="text-red size-12" />
          {!hint && <div className="text-xl font-bold">{i18next.t("publish.no-post-title")}</div>}
          <div className="text-gray-600 dark:text-gray-400 text-center max-w-[500px]">
            {hint ?? i18next.t("publish.no-post-hint")}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <Link href="/publish">
            <Button
              appearance="gray"
              size="sm"
              onClick={() => {
                // The publish pages share their state: the post shown here must
                // not become the start of a new one.
                clearAll();
                router.push("/publish");
              }}
            >
              {i18next.t("publish.back-to-editor")}
            </Button>
          </Link>
          <Link href={profileHref}>
            <Button size="sm">{i18next.t("publish.go-to-posts")}</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
