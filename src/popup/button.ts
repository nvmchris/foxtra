import { t } from "../shared/i18n";

/** A button for a popup section. The text `run` resolves to is announced below it. */
export function actionButton(label: string, run: () => Promise<string>) {
  const row = document.createElement("div");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  const note = document.createElement("p");
  note.className = "status";
  note.setAttribute("role", "status");
  let busy = false;
  button.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    try {
      note.textContent = await run();
    } catch (error) {
      console.error(error);
      note.textContent = t("actionFailed", label);
    } finally {
      busy = false;
    }
  });
  row.append(button, note);
  return row;
}
