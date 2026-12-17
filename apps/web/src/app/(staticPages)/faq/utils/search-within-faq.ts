import { faqKeysGeneral } from "@/consts";
import i18next from "i18next";

// `lng` lets the server search one request's ?lang= without changing the
// shared i18next instance; client callers omit it and use the active language.
export function searchWithinFaq(query: string, lng?: string) {
  return query.length > 0
    ? [...faqKeysGeneral].filter((x) =>
        i18next.t(`static.faq.${x}-body`, { lng }).toLocaleLowerCase().includes(query.toLocaleLowerCase())
      )
    : [...faqKeysGeneral];
}

export function searchWithinFaqStrict(query: string) {
  return query.length > 0
    ? [...faqKeysGeneral].filter((x) =>
        i18next.t(`static.faq.${x}-body`).toLocaleLowerCase().includes(query.toLocaleLowerCase())
      )
    : [];
}
