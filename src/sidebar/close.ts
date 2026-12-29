// Closing tabs from the sidebar goes through the shared guard. Tests live in test/sidebar-close.test.ts.
import { type MessageKey, plural, t } from "../shared/i18n";
import { formatList } from "../shared/locale";
import {
  type ProtectionReason,
  protectionState,
  splitByProtection,
} from "../shared/tab-protection";

// The guard also reports "active" and "restricted". They do not apply here: the user picked these tabs.
const KEPT: ProtectionReason[] = ["locked", "unsaved-form"];
const ASKED: ProtectionReason[] = ["pinned", "audible"];
const WORDS: Partial<Record<ProtectionReason, MessageKey>> = {
  locked: "keptLocked",
  "unsaved-form": "keptUnsaved",
  pinned: "keptPinned",
  audible: "keptAudible",
};

export interface CloseResult {
  /** What to tell the user. */
  message: string;
  /** Pinned or playing tabs that close only if the user agrees. */
  waiting: number[];
}

/**
 * Closes these tabs, except locked ones and ones with unsaved form input. Pinned and playing tabs
 * wait for `agreed`. Closes nothing if the protection state cannot be read.
 * Firefox's "Reopen closed tab" undoes it.
 */
export async function closeTabs(ids: readonly number[], agreed = false): Promise<CloseResult> {
  const wanted = new Set(ids);
  const tabs = (await browser.tabs.query({})).filter((tab) => wanted.has(tab.id ?? -1));
  const split = splitByProtection(tabs, "close", "explicit", await protectionState(tabs));
  const close = split.allowed.map((tab) => tab.id as number);
  const waiting: number[] = [];
  const why = new Set<string>();
  let kept = 0;
  for (const { tab, reasons } of [...split.confirm, ...split.protected]) {
    const hard = reasons.filter((reason) => KEPT.includes(reason));
    const soft = agreed ? [] : reasons.filter((reason) => ASKED.includes(reason));
    if (!hard.length && !soft.length) {
      close.push(tab.id as number);
      continue;
    }
    if (hard.length) kept++;
    else waiting.push(tab.id as number);
    for (const reason of hard.length ? hard : soft) why.add(t(WORDS[reason] as MessageKey));
  }
  if (close.length) await browser.tabs.remove(close);
  const skipped = kept + waiting.length;
  const message = [
    close.length ? plural("tabsClosed", close.length, close.length) : "",
    skipped ? plural("tabsKept", skipped, skipped, formatList([...why])) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { message, waiting };
}
