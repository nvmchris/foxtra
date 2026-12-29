// End to end: the built extension in a real Firefox. Run with `npm run test:e2e`.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { EXTENSION_ID, EXTENSION_URL, launch, waitFor } from "./firefox.mjs";

const root = new URL("..", import.meta.url);
const ARTIFACTS = new URL("e2e-artifacts/", root);
const messages = JSON.parse(await readFile(new URL("static/_locales/en/messages.json", root)));

const PAGES = {
  popup: "popup/popup.html",
  options: "options.html",
  changelog: "changelog.html",
  sidebar: "sidebar/sidebar.html",
};
const HOSTILE_TITLE = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';
const SITE = {
  "/plain": { body: "<!doctype html><title>Plain</title><p>Plain</p>" },
  "/form": { body: '<!doctype html><title>Form</title><input id="field">' },
  "/strict": {
    body: '<!doctype html><title>Strict</title><input id="field">',
    headers: {
      "content-security-policy":
        "default-src 'none'; script-src 'none'; sandbox allow-same-origin allow-forms",
    },
  },
  // Markup in the title, and tags that are never closed.
  "/hostile": {
    body: `<!doctype html><title>${HOSTILE_TITLE.replace("</script>", "&lt;/script>")}</title><div><form><input id="field"><table><p "><b`,
  },
};

let server;
let base;
let firefox;
/** An extension page that stays open: the tests read and change the browser's state from it. */
let control;

before(async () => {
  server = createServer((request, response) => {
    const page = SITE[new URL(request.url, "http://127.0.0.1").pathname];
    response.writeHead(page ? 200 : 404, {
      "content-type": "text/html; charset=utf-8",
      ...page?.headers,
    });
    response.end(page?.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  firefox = await launch();
  console.log(`Firefox ${firefox.version}`);
  const installed = await firefox.send("webExtension.install", {
    extensionData: { type: "path", path: fileURLToPath(new URL("dist", root)) },
  });
  assert.equal(installed.extension, EXTENSION_ID);
  control = await firefox.open(`${EXTENSION_URL}/changelog.html`);
});

after(async () => {
  await firefox?.close();
  server?.close();
});

/** A test that leaves a screenshot and a log behind when it fails. */
function scenario(name, run) {
  test(name, async () => {
    try {
      await run();
    } catch (error) {
      await saveArtifacts(name, error).catch((e) => console.error("No artifacts", e));
      throw error;
    }
  });
}

async function saveArtifacts(name, error) {
  await mkdir(ARTIFACTS, { recursive: true });
  const file = name.replaceAll(/\W+/g, "-");
  const errors = await firefox?.extensionErrors().catch((e) => [String(e)]);
  await writeFile(
    new URL(`${file}.log`, ARTIFACTS),
    [
      String(error?.stack ?? error),
      "--- extension errors",
      ...(errors ?? []),
      "--- Firefox",
      firefox?.output(),
    ].join("\n"),
  );
  if (!firefox) return;
  await writeFile(new URL(`${file}.png`, ARTIFACTS), await firefox.screenshot(), "base64");
}

const stored = (area, key) =>
  firefox.evaluate(control, async (a, k) => (await browser.storage[a].get(k))[k], area, key);

const toggle = (id) => `#feature-${id} input[role="switch"]`;

/** Switches a feature on the options page, and waits until the background has followed. */
async function setFeature(options, id, on) {
  await firefox.click(options, toggle(id));
  await waitFor(`${id} to be ${on ? "on" : "off"}`, async () => {
    const enabled = await stored("local", `enabled:${id}`);
    const running = (await stored("session", "core.running")) ?? [];
    return enabled === on && running.includes(id) === on;
  });
}

async function openOptions() {
  const options = await firefox.open(`${EXTENSION_URL}/options.html`);
  await waitFor("the switches", () =>
    firefox.evaluate(options, () => !document.querySelector('[role="switch"]').disabled),
  );
  return options;
}

const tabIdOf = (url) =>
  firefox.evaluate(
    control,
    async (u) => (await browser.tabs.query({})).find((tab) => tab.url === u)?.id,
    url,
  );

/** Opens `path`, types into its field and waits until the form guard has recorded the tab. */
async function typeInto(path) {
  const page = await firefox.open(`${base}${path}`);
  await firefox.click(page, "#field");
  await firefox.type(page, "unsaved");
  const id = await waitFor(`the tab id of ${path}`, () => tabIdOf(`${base}${path}`));
  await waitFor(`${path} to count as unsaved`, async () =>
    (await stored("session", "tab-form-guard:dirty"))?.includes(id),
  );
  return { page, id };
}

scenario("installs and the background starts without errors", async () => {
  await waitFor("the install record", () => stored("local", "core.install"));
  assert.ok(
    await firefox.evaluate(control, async () => !!(await browser.runtime.getBackgroundPage())),
    "no background page",
  );
  assert.deepEqual(await firefox.extensionErrors(), []);
  // The check above is only worth something if an error would show up in it.
  await firefox.evaluate(control, async () => {
    const background = await browser.runtime.getBackgroundPage();
    background.reportError(new background.Error("e2e uncaught"));
    background.console.error("e2e logged");
  });
  await waitFor("both probe errors", async () => {
    const errors = (await firefox.extensionErrors()).join();
    return errors.includes("e2e uncaught") && errors.includes("e2e logged");
  });
  await firefox.forgetErrors();
});

scenario("a feature can be switched on and off, and stays so after a reload", async () => {
  const options = await openOptions();
  // These ask for permissions, so this goes through permissions.request().
  for (const id of ["tab-sidebar", "tab-form-guard", "tab-duplicate-warning"]) {
    await setFeature(options, id, true);
  }
  const reload = async () => {
    await firefox.send("browsingContext.reload", { context: options, wait: "complete" });
    await waitFor("the switches", () =>
      firefox.evaluate(options, () => !document.querySelector('[role="switch"]').disabled),
    );
  };
  const checked = () =>
    firefox.evaluate(options, (s) => document.querySelector(s).checked, toggle("tab-sidebar"));
  await reload();
  assert.equal(await checked(), true);
  await setFeature(options, "tab-sidebar", false);
  await reload();
  assert.equal(await checked(), false);
  await setFeature(options, "tab-sidebar", true);
});

scenario("every page shows its texts from _locales and has no empty labels", async () => {
  for (const [name, path] of Object.entries(PAGES)) {
    const page = await firefox.open(`${EXTENSION_URL}/${path}`);
    const problems = await waitFor(`${name} to render`, () =>
      firefox.evaluate(
        page,
        (texts) => {
          if (!document.title) return null;
          const found = [];
          for (const el of document.querySelectorAll("[data-i18n], [data-i18n-aria-label]")) {
            const { i18n, i18nAriaLabel } = el.dataset;
            // Some texts change after loading, like a button that toggles.
            if (i18n && el.textContent !== texts[i18n]?.message) found.push(`text ${i18n}`);
            if (i18nAriaLabel && el.ariaLabel !== texts[i18nAriaLabel]?.message)
              found.push(`label ${i18nAriaLabel}`);
          }
          for (const el of document.querySelectorAll("h1, h2, h3, button, label, legend, a")) {
            if (!el.closest("[hidden]") && !el.textContent.trim() && !el.ariaLabel)
              found.push(`empty ${el.outerHTML.slice(0, 80)}`);
          }
          if (document.body.innerText.includes("__MSG_")) found.push("unresolved __MSG_");
          return found;
        },
        messages,
      ),
    );
    assert.deepEqual(problems, [], name);
  }
});

scenario("form guard works on a strict CSP page", async () => {
  await typeInto("/strict");
});

scenario("a hostile title and broken HTML run nothing in the extension", async () => {
  await typeInto("/hostile");
  const sidebar = await firefox.open(`${EXTENSION_URL}/${PAGES.sidebar}`);
  await waitFor("the title in the sidebar", () =>
    firefox.evaluate(sidebar, (t) => document.body.textContent.includes(t), HOSTILE_TITLE),
  );
  const popup = await firefox.open(`${EXTENSION_URL}/${PAGES.popup}`);
  for (const page of [sidebar, popup]) {
    assert.deepEqual(
      await firefox.evaluate(page, () => [
        window.wrappedJSObject?.pwned ?? window.pwned ?? null,
        document.querySelectorAll("img[src='x'], body script:not([src])").length,
      ]),
      [null, 0],
    );
  }
});

scenario("tabs opened and closed at once leave the stored state right", async () => {
  // The sidebar of the test above is still open, so it follows the burst as well.
  const kept = await typeInto("/form?kept");
  const closed = await typeInto("/form?closed");
  const url = `${base}/plain`;
  // Whether a notification is really shown depends on the desktop (a CI runner has none),
  // so this records what the background asks Firefox to show.
  await firefox.evaluate(control, async () => {
    const background = await browser.runtime.getBackgroundPage();
    const { notifications } = background.browser;
    const create = notifications.create;
    background.e2eNotices = [];
    notifications.create = (id, options) => {
      background.e2eNotices.push(id);
      return create(id, options);
    };
  });
  const burst = await firefox.evaluate(
    control,
    async (address) => {
      const tabs = await Promise.all(
        Array.from({ length: 8 }, () => browser.tabs.create({ url: address, active: false })),
      );
      return tabs.map((tab) => tab.id);
    },
    url,
  );
  // Some of the same address, so the duplicate warning has something to say.
  await waitFor("a duplicate notice", () =>
    firefox.evaluate(control, async () => {
      const background = await browser.runtime.getBackgroundPage();
      return background.e2eNotices.some((id) => id.startsWith("tab-duplicate-warning:"));
    }),
  );
  // Close them together with a second burst that has not even loaded yet.
  const gone = await firefox.evaluate(
    control,
    async (ids, address) => {
      const more = await Promise.all(
        Array.from({ length: 8 }, () => browser.tabs.create({ url: address, active: false })),
      );
      const all = [...ids, ...more.map((tab) => tab.id)];
      await Promise.all(all.map((id) => browser.tabs.remove(id)));
      return all;
    },
    [...burst, closed.id],
    url,
  );
  await waitFor("the closed tabs to be forgotten", async () => {
    const dirty = await stored("session", "tab-form-guard:dirty");
    const fresh = (await stored("session", "tab-duplicate-warning.new")) ?? [];
    return dirty.includes(kept.id) && !gone.some((id) => dirty.includes(id) || fresh.includes(id));
  });
});

scenario("popup and options do not scroll sideways at 200% text size", async () => {
  // The widest a Firefox popup gets, and a narrow window for the options page.
  for (const [name, width] of [
    ["popup", 800],
    ["options", 480],
  ]) {
    const page = await firefox.open(`${EXTENSION_URL}/${PAGES[name]}`);
    await firefox.inBrowser((px) => {
      const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
      gBrowser.selectedBrowser.style.maxWidth = `${px}px`;
    }, width);
    await waitFor(`${name} to be ${width}px wide`, () =>
      firefox.evaluate(page, (px) => innerWidth === px, width),
    );
    await waitFor(`${name} to render`, () =>
      firefox.evaluate(page, () => !!document.querySelector("li")),
    );
    const overflow = await firefox.evaluate(page, () => {
      document.documentElement.style.fontSize = "200%";
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    assert.ok(overflow <= 0, `${name} overflows by ${overflow}px`);
  }
});

scenario("nothing in the whole run logged an extension error", async () => {
  assert.deepEqual(await firefox.extensionErrors(), []);
  assert.deepEqual((await stored("local", "core.errors")) ?? [], []);
});
