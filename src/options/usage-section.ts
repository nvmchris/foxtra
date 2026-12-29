import { features } from "../core/features";
import { plural, t } from "../shared/i18n";
import { formatNumber } from "../shared/locale";
import { button, element, followStorage, pageSection, replaceItems } from "./ui";
import { storageUsage } from "./usage";

const readable = (bytes: number) =>
  bytes < 1024
    ? plural("sizeBytes", bytes, bytes)
    : t(
        "sizeKilobytes",
        formatNumber(bytes / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      );

/** Options section: how much each feature stores, and clearing what is only a cache. */
export function usageSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(main, t("usageTitle"), t("usageIntro"));
  const list = element("ul");
  section.append(list, status);
  followStorage(async () => {
    const usage = storageUsage(all, await browser.storage.local.get(null));
    replaceItems(
      list,
      usage.map(({ name, bytes, cached }) => {
        const item = element("li", t("usageRow", name, readable(bytes)));
        if (cached.length) {
          const clear = button(t("clearCache"), () => {
            void run("clear the cached data", async () => {
              await browser.storage.local.remove(cached);
              return t("cacheCleared", name);
            });
          });
          clear.setAttribute("aria-label", t("clearCacheOf", name));
          item.append(clear);
        }
        return item;
      }),
    );
  });
}
