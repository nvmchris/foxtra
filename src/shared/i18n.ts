import { formatNumber, pluralForm } from "./locale";

/**
 * Every visible text comes from `static/_locales`. The English file defines the keys.
 * Call `t` while rendering, never at import time: the registry must touch no browser API.
 */
export type MessageKey = keyof typeof import("../../static/_locales/en/messages.json");

/** Base names of the messages that come as `<base>_one` and `<base>_other`. */
export type PluralKey = {
  [K in MessageKey]: K extends `${infer Base}_one` ? Base : never;
}[MessageKey];

/**
 * `values` fill the message's placeholders, in the order of their `$1`, `$2`, ...
 * Numbers are formatted for the user's locale.
 */
export const t = (key: MessageKey, ...values: (string | number)[]) =>
  browser.i18n.getMessage(
    key,
    values.map((value) => (typeof value === "number" ? formatNumber(value) : value)),
  );

/** `count` only picks the form; pass it in `values` too if the text shows it. */
export const plural = (key: PluralKey, count: number, ...values: (string | number)[]) =>
  t(`${key}_${pluralForm(count)}`, ...values);

/** Fills a static page: `data-i18n` sets the text, `data-i18n-aria-label` the label. */
export function localizePage(doc: Document = document) {
  doc.documentElement.lang = t("pageLanguage");
  // Firefox's own message: "rtl" when its interface runs from right to left.
  doc.documentElement.dir = browser.i18n.getMessage("@@bidi_dir");
  for (const el of doc.querySelectorAll<HTMLElement>("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n as MessageKey);
  }
  for (const el of doc.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel as MessageKey));
  }
}
