"use client";

import { FormControl, InputGroup } from "@ui/input";
import { Button } from "@ui/button";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { success } from "@/features/shared";
import i18next from "i18next";
import { clipboard } from "@/utils/clipboard";
import { useGlobalStore } from "@/core/global-store";
import { copyContent } from "@ui/svg";
import { useDebounce } from "react-use";

export function FaqSearchBar() {
  const params = useSearchParams();
  const router = useRouter();

  const search = params?.get("q") ?? "";
  const [searchInput, setSearchInput] = useState(search);

  const lang = useGlobalStore((state) => state.lang);

  const copyToClipboard = useCallback((text: string) => {
    success(i18next.t("static.faq.search-link-copied"));
    clipboard(text);
  }, []);

  useDebounce(
    () => {
      if (searchInput === search) return;
      // The rest of the address stays, the language above all.
      const next = new URLSearchParams(params?.toString());
      if (searchInput) next.set("q", searchInput);
      else next.delete("q");
      router.replace(`?${next}`);
    },
    500,
    [searchInput]
  );

  return (
    <>
      <InputGroup
        append={
          <Button
            size="sm"
            className="copy-to-clipboard"
            disabled={search.length === 0}
            onClick={() => {
              copyToClipboard(
                `https://ecency.com/faq?q=${encodeURIComponent(search)}&lang=${lang.split("-")[0]}`
              );
            }}
            icon={copyContent}
            aria-label={i18next.t("g.copy", { defaultValue: "Copy" })}
          />
        }
        className="mb-3 w-[75%]"
      >
        <FormControl
          type="text"
          placeholder={`${i18next.t("static.faq.search-placeholder")}`}
          className="w-[75%]"
          onChange={(e) => setSearchInput(e.target.value)}
          value={searchInput}
          autoFocus={true}
        />
      </InputGroup>
    </>
  );
}
