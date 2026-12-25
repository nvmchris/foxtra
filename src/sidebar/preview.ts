// Pictures of tabs for the sidebar. Held in memory only, and gone when the panel closes.
import { on } from "../core/feature";

/**
 * Captures after a short rest on a tab and keeps the last few pictures. A picture that arrives
 * after the user moved on, or after the tab changed, is thrown away.
 */
export function previewer(
  capture: (tabId: number) => Promise<string | undefined>,
  draw: (picture: string | undefined) => void,
  delay = 400,
  limit = 20,
) {
  const cache = new Map<number, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wanted: { id: number } | undefined;

  const cancel = () => {
    clearTimeout(timer);
    wanted = undefined;
    draw(undefined);
  };

  return {
    cancel,
    want(id: number) {
      cancel();
      const mine = { id };
      wanted = mine;
      timer = setTimeout(async () => {
        // A restricted page refuses: no picture then.
        const picture = cache.get(id) ?? (await capture(id).catch(() => undefined));
        if (wanted !== mine || !picture) return;
        cache.delete(id);
        cache.set(id, picture);
        if (cache.size > limit) cache.delete(cache.keys().next().value as number);
        draw(picture);
      }, delay);
    },
    /** The tab navigated, was used or closed. */
    forget(id: number) {
      cache.delete(id);
      if (wanted?.id === id) cancel();
    },
    clear() {
      cancel();
      cache.clear();
    },
  };
}

async function capture(tabId: number) {
  // A picture of an unloaded tab would be empty, and must not load it.
  if ((await browser.tabs.get(tabId)).discarded) return undefined;
  return browser.tabs.captureTab(tabId, { format: "jpeg", quality: 60, scale: 0.25 });
}

/** Shows previews for the rows of `list` until the returned function is called. */
export function watchPreviews(list: HTMLElement): () => void {
  const image = document.createElement("img");
  image.className = "preview";
  // The row already names the tab, so the picture adds nothing for a screen reader.
  image.alt = "";
  let row: HTMLElement | undefined;
  const previews = previewer(capture, (picture) => {
    if (!picture || !row) return image.remove();
    image.src = picture;
    document.body.append(image);
    // In the half of the panel where the row is not.
    const below = row.getBoundingClientRect().top < innerHeight / 2;
    image.style.top = below ? "auto" : "8px";
    image.style.bottom = below ? "8px" : "auto";
  });

  const stop = new AbortController();
  const { signal } = stop;
  const enter = (event: Event) => {
    const tab = (event.target as Element).closest<HTMLElement>(".tab");
    const id = Number(tab?.dataset.id);
    if (!tab || id < 0) return previews.cancel();
    row = tab;
    previews.want(id);
  };
  list.addEventListener("mouseover", enter, { signal });
  list.addEventListener("focusin", enter, { signal });
  for (const type of ["mouseleave", "focusout", "dragstart", "contextmenu", "click"])
    list.addEventListener(type, previews.cancel, { signal });
  addEventListener("scroll", previews.cancel, { signal });
  addEventListener("keydown", (event) => event.key === "Escape" && previews.cancel(), { signal });

  const listeners = [
    on(
      () => browser.tabs.onUpdated,
      (tabId: number) => previews.forget(tabId),
      { properties: ["status", "url"] },
    ),
    on(
      () => browser.tabs.onActivated,
      (info: { tabId: number; previousTabId?: number }) => {
        // The tab that was in use has probably changed since its picture.
        if (info.previousTabId !== undefined) previews.forget(info.previousTabId);
        previews.forget(info.tabId);
      },
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) => previews.forget(tabId),
    ),
  ];
  const removers = listeners.map((listener) => listener.attach(listener.handler));

  return () => {
    stop.abort();
    for (const remove of removers) remove?.();
    previews.clear();
  };
}
