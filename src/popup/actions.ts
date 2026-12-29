import { t } from "../shared/i18n";

/**
 * A button a feature adds to the toolbar popup.
 *
 * The popup can close at any moment, which stops `run` halfway. Work with several steps belongs
 * in the background: `run` only starts it with a message (`send` from core/messaging).
 * A text an async `run` resolves to is shown instead of "Done.".
 */
export interface PopupAction {
  id: string;
  label: string;
  run(): unknown;
  available?(): Promise<{ ok: true } | { ok: false; reason: string }>;
}

export type Availability = { ok: true } | { ok: false; reason: string };

/** A block a feature adds under its name in the toolbar popup. */
export interface PopupSection {
  title: string;
  render(el: HTMLElement): void | Promise<void>;
}

/** A throwing or malformed `available()` disables only its own action. */
export async function availabilityOf(action: PopupAction): Promise<Availability> {
  if (!action.available) return { ok: true };
  try {
    const result = await action.available();
    return result.ok
      ? { ok: true }
      : { ok: false, reason: result.reason || t("actionUnavailable") };
  } catch {
    return { ok: false, reason: t("actionUnavailable") };
  }
}
