"use client";

import { CommentEditForm } from "@/features/shared/comment/comment-edit-form";
import { Entry } from "@/entities";
import { useRouter } from "next/navigation";
import { EntryPageContext } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/context";
import { delay } from "@/utils";
import { useContext, useEffect, useMemo } from "react";
import useLocalStorage from "react-use/lib/useLocalStorage";
import { PREFIX } from "@/utils/local-storage";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { useQuery } from "@tanstack/react-query";

interface Props {
  entry: Entry;
}

function isEntry(x: unknown): x is Entry {
  return !!x && typeof x === "object" && "author" in (x as any) && "permlink" in (x as any);
}

export function EntryPageEdit({ entry: initialEntry }: Props) {
  const router = useRouter();
  const { data: entryRaw } =
      useQuery(EcencyEntriesCacheManagement.getEntryQuery(initialEntry));

  // ✅ Use a guaranteed Entry for the rest of the component
  const entry = useMemo<Entry>(() => (isEntry(entryRaw) ? entryRaw : initialEntry), [entryRaw, initialEntry]);

  const [_, __, clearText] = useLocalStorage(PREFIX + "_c_t", "");
  const { commentsInputRef, isEdit, setIsEdit } = useContext(EntryPageContext);

  useEffect(() => {
    if (!isEdit) {
      clearText();
    }
  }, [isEdit, clearText]);

  if (!isEdit) return null;

  return (
      <div className="relative">
        <CommentEditForm
            entry={entry}
            onDone={async () => {
              await delay(2000);
              router.push(`/@${entry.author}/${entry.permlink}`);
              // Often the address this page has already, which leaves the form open.
              setIsEdit(false);
            }}
            onCancel={() => setIsEdit(false)}
            inputRef={commentsInputRef}
        />
      </div>
  );
}

export default EntryPageEdit;
