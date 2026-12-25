import { features } from "../core/features";
import { button, element, followStorage, pageSection, replaceItems } from "./ui";
import { storageUsage } from "./usage";

const readable = (bytes: number) =>
  bytes < 1024 ? `${bytes} bytes` : `${(bytes / 1024).toFixed(1)} KB`;

/** Options section: how much each feature stores, and clearing what is only a cache. */
export function usageSection(main: HTMLElement, all = features) {
  const { section, status, run } = pageSection(
    main,
    "Storage usage",
    "Approximate size of what is stored on this computer. Clearing cached data keeps settings and saved data.",
  );
  const list = element("ul");
  section.append(list, status);
  followStorage(async () => {
    const usage = storageUsage(all, await browser.storage.local.get(null));
    replaceItems(
      list,
      usage.map(({ name, bytes, cached }) => {
        const item = element("li", `${name}: ${readable(bytes)} `);
        if (cached.length) {
          const clear = button("Clear cached data", () => {
            void run("clear the cached data", async () => {
              await browser.storage.local.remove(cached);
              return `Cleared the cached data of ${name}.`;
            });
          });
          clear.setAttribute("aria-label", `Clear cached data of ${name}`);
          item.append(clear);
        }
        return item;
      }),
    );
  });
}
