// Startup time and memory use of the built extension, with no features and with all on.
// Run with `npm run measure`; method and budget are in the README. A report only:
// timings are too noisy for a CI gate.
import { readFile } from "node:fs/promises";
import { freemem } from "node:os";
import { fileURLToPath } from "node:url";
import { EXTENSION_ID, EXTENSION_URL, launch, waitFor } from "../e2e/firefox.mjs";

const TAB_COUNTS = [10, 100, 1000];
const STARTS = 5;
const MEMORY_READINGS = 3;
const NEEDED_FREE_GB = 4;
const DIST = fileURLToPath(new URL("../dist", import.meta.url));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const spread = (values, digits) =>
  `${median(values).toFixed(digits)} (${Math.min(...values).toFixed(digits)}–${Math.max(...values).toFixed(digits)})`;

async function checkFreeMemory() {
  // MemAvailable counts reclaimable cache; os.freemem() is the stricter fallback.
  const meminfo = await readFile("/proc/meminfo", "utf8").catch(() => "");
  const kib = /^MemAvailable:\s+(\d+)/m.exec(meminfo)?.[1];
  const free = (kib ? Number(kib) * 1024 : freemem()) / 1024 ** 3;
  if (free < NEEDED_FREE_GB) {
    throw new Error(`Only ${free.toFixed(1)} GB of memory available, need ${NEEDED_FREE_GB}.`);
  }
}

/** The extension process: its resident memory in MB and the CPU time it has used. */
const extensionProcess = (firefox) =>
  firefox.inBrowser(async () => {
    const { children } = await ChromeUtils.requestProcInfo();
    const found = children.filter((child) => child.type === "extension");
    if (!found.length) throw new Error("No extension process");
    const sum = (key) => found.reduce((total, child) => total + Number(child[key]), 0);
    return { mb: sum("memory") / 1e6, cpu: sum("cpuTime") / 1e6 };
  });

/** Waits until the features are done reacting: under 20 ms of CPU within half a second. */
async function idle(firefox) {
  let last = (await extensionProcess(firefox)).cpu;
  await waitFor("the extension to be idle", async () => {
    await sleep(500);
    const { cpu } = await extensionProcess(firefox);
    const quiet = cpu - last < 20;
    last = cpu;
    return quiet;
  });
}

async function memory(firefox) {
  await idle(firefox);
  const readings = [];
  for (let i = 0; i < MEMORY_READINGS; i++) {
    await firefox.inBrowser(() => {
      // What the buttons of about:memory do, in this process and in the children.
      for (const topic of ["child-gc-request", "child-cc-request", "child-mmu-request"]) {
        Services.obs.notifyObservers(null, topic);
      }
      Cu.forceGC();
      Cu.forceCC();
    });
    await sleep(700);
    readings.push((await extensionProcess(firefox)).mb);
  }
  return median(readings);
}

/** Reloads the extension and returns a new extension page: the reload closes the old ones. */
async function reload(firefox) {
  await firefox.inBrowser(async (id) => {
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs",
    );
    await (await AddonManager.getAddonByID(id)).reload();
  }, EXTENSION_ID);
  await sleep(300); // Opening a page right away would compete with the start.
  return firefox.open(`${EXTENSION_URL}/changelog.html`);
}

/** Milliseconds from the creation of the background page to its "ready" mark. */
async function startTimes(firefox) {
  const times = [];
  let page;
  for (let i = 0; i < STARTS; i++) {
    page = await reload(firefox);
    times.push(
      await waitFor("the background to be ready", () =>
        firefox.evaluate(page, async () => {
          const background = await browser.runtime.getBackgroundPage();
          return background?.performance.getEntriesByName("foxtra-ready")[0]?.startTime;
        }),
      ),
    );
    await idle(firefox);
  }
  return { times, page };
}

/** Grants every optional permission and switches every feature on. */
async function enableAll(firefox) {
  await firefox.inBrowser(async (id) => {
    const { ExtensionPermissions } = ChromeUtils.importESModule(
      "resource://gre/modules/ExtensionPermissions.sys.mjs",
    );
    const { extension } = WebExtensionPolicy.getByID(id);
    const { optional_permissions, optional_host_permissions } = extension.manifest;
    const permissions = { permissions: optional_permissions, origins: optional_host_permissions };
    await ExtensionPermissions.add(id, permissions, extension);
  }, EXTENSION_ID);
  const options = await firefox.open(`${EXTENSION_URL}/options.html`);
  await waitFor("the switches", () =>
    firefox.evaluate(options, () => !!document.querySelector('[role="switch"]')),
  );
  await firefox.evaluate(options, async () => {
    const items = document.querySelectorAll('[id^="feature-"]:has([role="switch"])');
    const on = [...items].map((item) => [`enabled:${item.id.slice("feature-".length)}`, true]);
    await browser.storage.local.set(Object.fromEntries(on));
  });
}

/** Adds discarded tabs, which load nothing, until there are `count`, spread over 50 sites. */
async function fillTabs(firefox, page, count) {
  await firefox.evaluate(
    page,
    async (target) => {
      let open = (await browser.tabs.query({})).length;
      while (open < target) {
        const batch = Array.from({ length: Math.min(50, target - open) }, (_, i) => {
          const n = open + i;
          const url = `http://site${n % 50}.test/page${n}`;
          return browser.tabs.create({ url, title: `Page ${n}`, discarded: true, active: false });
        });
        open += (await Promise.all(batch)).length;
      }
    },
    count,
  );
}

async function measure(allOn) {
  await checkFreeMemory();
  // The background page must not be suspended while it is measured.
  const firefox = await launch({ "extensions.background.idle.timeout": 600_000 });
  try {
    await firefox.send("webExtension.install", { extensionData: { type: "path", path: DIST } });
    if (allOn) await enableAll(firefox);
    let page = await reload(firefox);
    const result = { version: firefox.version, memory: {}, start: {} };
    for (const count of TAB_COUNTS) {
      await fillTabs(firefox, page, count);
      result.memory[count] = await memory(firefox);
      // The fewest and the most tabs show whether starting gets slower with them.
      if (count !== TAB_COUNTS[1]) {
        const { times, page: latest } = await startTimes(firefox);
        result.start[count] = times;
        page = latest;
      }
    }
    result.running = await firefox.evaluate(page, async () => {
      return (await browser.storage.session.get("core.running"))["core.running"]?.length ?? 0;
    });
    result.errors = await firefox.extensionErrors();
    return result;
  } finally {
    await firefox.close();
  }
}

const off = await measure(false);
const all = await measure(true);

console.log(`Firefox ${off.version}; features running: ${off.running} and ${all.running}\n`);
console.log("| Measure | Tabs | No features | All features |\n| --- | ---: | ---: | ---: |");
for (const count of Object.keys(off.start)) {
  const [a, b] = [off, all].map((r) => spread(r.start[count], 0));
  console.log(`| Start, ms: median (min–max) of ${STARTS} | ${count} | ${a} | ${b} |`);
}
for (const count of TAB_COUNTS) {
  const [a, b] = [off, all].map((r) => r.memory[count].toFixed(1));
  console.log(`| Extension process memory, MB | ${count} | ${a} | ${b} |`);
}
for (const [name, { errors }] of Object.entries({ "no features": off, "all features": all })) {
  if (errors.length) {
    console.log(`\n${errors.length} extension errors with ${name}, first:\n${errors[0]}`);
  }
}
