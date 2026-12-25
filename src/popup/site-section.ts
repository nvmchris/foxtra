import { reportError } from "../core/errors";
import type { Feature } from "../core/feature";
import { getSetting, isLocked, setSetting } from "../core/settings";
import { isAllowed, siteRulesSetting } from "../core/site-rules";
import { siteOf, withRule } from "./site";

export async function showSite(on: Feature[], doc: Document) {
  const siteInfo = doc.querySelector<HTMLElement>("#site-info");
  const toggles = doc.querySelector<HTMLElement>("#site-toggles");
  if (!siteInfo || !toggles) return;
  toggles.replaceChildren();
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const info = siteOf(tab?.url);
    if (info.kind === "restricted") {
      siteInfo.textContent = `${info.reason} Site settings are not available here.`;
      return;
    }
    const ruled = on.filter((feature) => feature.siteRules);
    siteInfo.textContent = `Site: ${info.domain}`;
    if (!ruled.length) siteInfo.textContent += ". No feature that is on has site settings.";
    for (const feature of ruled) {
      const rule = siteRulesSetting(feature.id);
      const item = doc.createElement("li");
      const label = doc.createElement("label");
      const box = doc.createElement("input");
      box.type = "checkbox";
      box.checked = isAllowed(info.domain, await getSetting(rule));
      box.addEventListener("change", async () => {
        const allowed = box.checked;
        try {
          // The rules editor in the options takes the same lock, so no write gets lost.
          await navigator.locks.request(rule.key, async () =>
            setSetting(rule, withRule(await getSetting(rule), info.domain, allowed)),
          );
        } catch (error) {
          siteInfo.textContent = "Could not save this site setting.";
          await reportError("popup", "save a site setting", error);
          box.checked = isAllowed(info.domain, await getSetting(rule));
        }
      });
      box.disabled = await isLocked(rule);
      const by = box.disabled ? " (set by your organization)" : "";
      label.append(box, ` ${feature.name}${by}`);
      item.append(label);
      toggles.append(item);
    }
  } catch (error) {
    siteInfo.textContent = "Could not read this tab.";
    await reportError("popup", "read the current site", error);
  }
}
