// Makes the pictures of docs/user-guide.md again. Run with `npm run screenshots`.
// A headless Firefox with a throwaway profile; every web page is made up and served here.
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { EXTENSION_URL, launch, waitFor } from "../e2e/firefox.mjs";

const root = new URL("..", import.meta.url);
const IMAGES = new URL("docs/images/", root);
const MAX_BYTES = 150 * 1024;
const PINNED = "http://mail.example/";
const PAGES = {
  [PINNED]: "Inbox",
  "http://recipes.example/soup": "Tomato soup recipe",
  "http://recipes.example/bread": "Simple bread recipe",
  "http://garden.example/herbs": "Growing herbs at home",
  "http://garden.example/roses": "Caring for roses",
  "http://trains.example/times": "Train times",
  "http://library.example/hours": "Library opening hours",
};
const GROUPS = [
  { label: "Cooking", color: "orange", host: "recipes.example" },
  { label: "Garden", color: "green", host: "garden.example" },
];
// Opened a second time, so there is a duplicate to show.
const DUPLICATE = "http://trains.example/times";
const FEATURES = [
  "sessions-save",
  "tab-duplicates",
  "tab-search",
  "tab-sort",
  "sidebar-tab-groups",
  "tab-sidebar",
];

// Firefox sends its http requests here, so the made-up addresses work without a network.
const server = createServer((request, response) => {
  const title = PAGES[request.url];
  response.writeHead(title ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  response.end(title && `<!doctype html><title>${title}</title><h1>${title}</h1>`);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

async function save(name, base64) {
  const png = Buffer.from(base64, "base64");
  if (png.length > MAX_BYTES) throw new Error(`${name} is ${png.length} bytes`);
  await writeFile(new URL(`${name}.png`, IMAGES), png);
  console.log(`${name}.png ${png.length} bytes`);
}

/** Narrows the selected tab, which keeps the width in the background too. */
const narrow = (width) =>
  firefox.inBrowser((px) => {
    const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
    gBrowser.selectedBrowser.style.maxWidth = `${px}px`;
  }, width);

/** The page, or only the box of `selector`. */
async function capture(name, context, selector) {
  const clip =
    selector &&
    (await firefox.evaluate(
      context,
      (s) => {
        const { x, y, width, height } = document.querySelector(s).getBoundingClientRect();
        return {
          type: "box",
          x: x + scrollX - 8,
          y: y + scrollY,
          width: width + 16,
          height: height + 8,
        };
      },
      selector,
    ));
  const { data } = await firefox.send("browsingContext.captureScreenshot", {
    context,
    origin: clip ? "document" : "viewport",
    ...(clip && { clip }),
  });
  await save(name, data);
}

async function shoot() {
  const options = await firefox.open(`${EXTENSION_URL}/options.html`);
  await narrow(800);
  await waitFor("the switches", () =>
    firefox.evaluate(options, () => !document.querySelector('[role="switch"]')?.disabled),
  );
  for (const id of FEATURES) {
    await firefox.click(options, `#feature-${id} input[role="switch"]`);
    await waitFor(`${id} to run`, () =>
      firefox.evaluate(
        options,
        async (i) =>
          (await browser.storage.session.get("core.running"))["core.running"]?.includes(i),
        id,
      ),
    );
  }
  await firefox.evaluate(options, () => {
    document.activeElement.blur();
    scrollTo(0, 0);
  });
  await capture("settings", options);

  // The made-up tabs replace the first ones, apart from the options page.
  await firefox.inBrowser(
    (addresses, pinned, groups, extension) => {
      const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
      const old = gBrowser.tabs.filter(
        (t) => !t.linkedBrowser.currentURI.spec.startsWith(extension),
      );
      const tabs = addresses.map((address) => [address, gBrowser.addTrustedTab(address)]);
      for (const tab of old) gBrowser.removeTab(tab);
      for (const [address, tab] of tabs) if (address === pinned) gBrowser.pinTab(tab);
      for (const { label, color, host } of groups) {
        const members = tabs.filter(([address]) => address.includes(host)).map(([, tab]) => tab);
        gBrowser.addTabGroup(members, { label, color, insertBefore: members[0] });
      }
      gBrowser.selectedTab = tabs.at(-1)[1];
    },
    [...Object.keys(PAGES), DUPLICATE],
    PINNED,
    GROUPS,
    "moz-extension:",
  );
  await waitFor("the titles", () =>
    firefox.inBrowser((titles) => {
      const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
      return titles.every((title) => gBrowser.tabs.some((tab) => tab.label === title));
    }, Object.values(PAGES)),
  );

  // The popup is read in a background tab, so a web page is the active tab as in real use.
  const popup = await firefox.open(`${EXTENSION_URL}/popup/popup.html`);
  await narrow(400);
  await firefox.evaluate(popup, async () => {
    await browser.storage.local.set({ "popup.welcomeDone": true });
  });
  await firefox.inBrowser((address) => {
    const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
    const options = gBrowser.tabs.find((t) =>
      t.linkedBrowser.currentURI.spec.endsWith("options.html"),
    );
    gBrowser.removeTab(options);
    gBrowser.selectedTab = gBrowser.tabs.find((t) => t.linkedBrowser.currentURI.spec === address);
  }, "http://library.example/hours");
  await firefox.send("browsingContext.reload", { context: popup, wait: "complete" });
  await waitFor("the popup", () =>
    firefox.evaluate(popup, () => !!document.querySelector("#features li li, #features button")),
  );
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await capture("popup", popup, "body");

  await firefox.evaluate(popup, () => {
    const input = document.querySelector('#features input[type="search"]');
    input.value = "recipe";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await capture("search", popup, '#features li:has(input[type="search"])');

  // The real sidebar, drawn from the browser window: it lists only the tabs of the window.
  await firefox.inBrowser(() => {
    const window = Services.wm.getMostRecentWindow("navigator:browser");
    const { gBrowser } = window;
    for (const tab of gBrowser.tabs.filter((t) =>
      t.linkedBrowser.currentURI.spec.startsWith("moz-extension:"),
    ))
      gBrowser.removeTab(tab);
    return window.SidebarController.show("foxtra_nvmchris-sidebar-action");
  });
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const sidebar = await firefox.inBrowser(async () => {
    const window = Services.wm.getMostRecentWindow("navigator:browser");
    const box = window.document.getElementById("sidebar").getBoundingClientRect();
    const height = Math.min(box.height, 520);
    const image = await window.browsingContext.currentWindowGlobal.drawSnapshot(
      new window.DOMRect(box.x, box.y, box.width, height),
      1,
      "white",
    );
    const canvas = window.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await save("sidebar", sidebar);
}

let firefox;
try {
  firefox = await launch({
    "network.proxy.http_port": server.address().port,
    "dom.security.https_first": false,
  });
  await firefox.send("webExtension.install", {
    extensionData: { type: "path", path: fileURLToPath(new URL("dist", root)) },
  });
  await shoot();
} finally {
  await firefox?.close();
  server.close();
}
