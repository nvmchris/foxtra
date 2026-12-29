/**
 * Locale-aware output, for visible text only: exports, storage and the diagnostics report
 * stay locale independent. Call while rendering, like `t`.
 */

/** The user's regional habits: the order of a date, the decimal mark. */
const userLocale = () => browser.i18n.getUILanguage();

/**
 * Grammar follows the words shown, not the browser: without a locale file for the
 * UI language the text is English, so plurals and lists are too.
 */
const textLocale = () => browser.i18n.getMessage("pageLanguage");

export const formatDateTime = (time: number) =>
  new Intl.DateTimeFormat(userLocale(), { dateStyle: "medium", timeStyle: "medium" }).format(time);

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(userLocale(), options).format(value);

/** "a, b and c". */
export const formatList = (items: string[]) => new Intl.ListFormat(textLocale()).format(items);

/** Which of the `_one` and `_other` messages fits `count`. */
export const pluralForm = (count: number) =>
  // shortcut: two forms only, add keys when a language needs more (e.g. Polish).
  new Intl.PluralRules(textLocale()).select(count) === "one" ? "one" : "other";
