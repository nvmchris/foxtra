import { t } from "../shared/i18n";

export interface RowButton {
  label: string;
  /** Needs a second click, for what cannot be taken back or reaches further. */
  confirm?: boolean;
  /** Resolves to the text shown in the status line. */
  run(): Promise<string>;
}

export interface Row {
  name: string;
  buttons: RowButton[];
}

/** A popup section body: named rows with buttons and one status line. Reloads after each action. */
export async function renderRows(el: HTMLElement, load: () => Promise<Row[]>, empty: string) {
  const list = document.createElement("ul");
  const status = document.createElement("p");
  status.className = "status";
  status.setAttribute("role", "status");
  el.replaceChildren(list, status);

  const show = async () => {
    const rows = await load();
    list.replaceChildren(
      ...rows.map(({ name, buttons }) => {
        const item = document.createElement("li");
        const label = document.createElement("p");
        label.textContent = name;
        label.dir = "auto";
        const row = document.createElement("div");
        row.append(...buttons.map((b) => button(name, b)));
        item.append(label, row);
        return item;
      }),
    );
    return rows.length;
  };

  const button = (name: string, { label, confirm, run }: RowButton) => {
    const element = document.createElement("button");
    element.type = "button";
    const write = (text: string) => {
      element.textContent = text;
      element.setAttribute("aria-label", t("labelledAction", text, name));
    };
    write(label);
    let asked = false;
    element.addEventListener("click", async (event) => {
      // A double click must not count as the confirmation, or save twice.
      if (event.detail > 1) return;
      if (confirm && !asked) {
        asked = true;
        write(t("confirmAction", label.toLowerCase()));
        return;
      }
      const at = element.getAttribute("aria-label");
      try {
        // Called without an await before it, so that the clipboard still sees the click.
        const done = run();
        status.textContent = await done;
        await show();
        // The list was rebuilt: put keyboard focus back.
        const all = [...list.querySelectorAll("button")];
        (all.find((b) => b.getAttribute("aria-label") === at) ?? all[0])?.focus();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : t("actionFailed", label);
      }
    });
    return element;
  };

  if ((await show()) === 0) status.textContent = empty;
}
