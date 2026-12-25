import { reportError } from "../core/errors";
import type { Section } from "./sections";
import { type UndoResult, undoLastChange } from "./undo";

const HIDE_AFTER_MS = 8_000;
const results: Record<UndoResult, string> = {
  undone: "Change undone.",
  "changed-elsewhere": "Setting changed elsewhere, undo skipped.",
  nothing: "Nothing to undo.",
};

let region: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The time is up, but focus was on Undo, so the message stays until focus leaves. */
let expired = false;

/** Adds the status region at page load, so that the text set later is announced. */
export const undoToast: Section = (main) => {
  region = document.createElement("div");
  region.className = "toast";
  region.setAttribute("role", "status");
  main.append(region);
};

function hide() {
  clearTimeout(timer);
  region?.replaceChildren();
}

function say(text: string, undo: boolean) {
  if (!region) return;
  const message = document.createElement("span");
  message.textContent = text;
  const nodes = [message];
  if (undo) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Undo";
    button.addEventListener("click", () => void runUndo());
    button.addEventListener("focusout", () => {
      if (expired) hide();
    });
    nodes.push(button);
  }
  region.replaceChildren(...nodes);
  expired = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    expired = true;
    if (!region?.contains(document.activeElement)) hide();
  }, HIDE_AFTER_MS);
}

async function runUndo() {
  let text: string;
  try {
    text = results[await undoLastChange()];
  } catch (error) {
    void reportError("core", "options page: undo a setting change", error);
    text = "Could not undo the change.";
  }
  say(text, false);
}

/** Shows a message with an Undo button. Call it right after changeSetting. Does not move focus. */
export function showUndoToast(message: string) {
  say(message, true);
}
