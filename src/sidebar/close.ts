// Closing tabs from the sidebar goes through the shared guard. Tests live in test/sidebar-close.test.ts.
import {
  type ProtectionReason,
  protectionState,
  splitByProtection,
} from "../shared/tab-protection";

// The guard also reports "active" and "restricted". They do not apply here: the user picked these tabs.
const KEPT: ProtectionReason[] = ["locked", "unsaved-form"];
const ASKED: ProtectionReason[] = ["pinned", "audible"];
const WORDS: Partial<Record<ProtectionReason, string>> = {
  locked: "locked",
  "unsaved-form": "with unsaved form input",
  pinned: "pinned",
  audible: "playing sound",
};

export interface CloseResult {
  /** What to tell the user. */
  message: string;
  /** Pinned or playing tabs that close only if the user agrees. */
  waiting: number[];
}

const tabsText = (n: number) => `${n} ${n === 1 ? "tab" : "tabs"}`;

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
    for (const reason of hard.length ? hard : soft) why.add(WORDS[reason] as string);
  }
  if (close.length) await browser.tabs.remove(close);
  const skipped = kept + waiting.length;
  const message = [
    close.length ? `Closed ${tabsText(close.length)}.` : "",
    skipped ? `Kept ${tabsText(skipped)}: ${[...why].join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { message, waiting };
}
