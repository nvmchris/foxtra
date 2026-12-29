import { beforeEach, expect, test } from "vitest";
import { plural, t } from "../src/shared/i18n";
import { formatList, formatNumber, pluralForm } from "../src/shared/locale";
import { fakeI18n, stubBrowser } from "./fake-browser";

const stub = (ui: string) => stubBrowser({ i18n: { ...fakeI18n(), getUILanguage: () => ui } });

beforeEach(() => stub("de-DE"));

test("numbers follow the user's locale, also inside messages", () => {
  expect(formatNumber(1234.5)).toBe("1.234,5");
  expect(t("tabsFound_other", 1234)).toBe("1.234 tabs found");
});

test("plurals and lists follow the language of the text, not of the browser", () => {
  stub("fr");
  // French would count 0 as singular and join with "et".
  expect(pluralForm(0)).toBe("other");
  expect(plural("mergedAll", 1, 1)).toBe("Moved 1 tab.");
  expect(formatList(["a", "b"])).toBe("a and b");
});
