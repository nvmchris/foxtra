// A headless Firefox with a throwaway profile, driven over WebDriver BiDi and Marionette
// with Node's built-ins only: no driver, no extra dependency.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectMarionette } from "./marionette.mjs";

export const EXTENSION_ID = "foxtra@nvmchris";
const UUID = "0f0f0f0f-e2e0-4e2e-8e2e-000000000000";
export const EXTENSION_URL = `moz-extension://${UUID}`;
const BINARY = process.env.FIREFOX_BIN ?? "firefox";
const TIMEOUT_MS = 30_000;

// Only for the throwaway profile. The shipped manifest stays as it is.
const PREFS = {
  // Any free port; Firefox writes it to the profile.
  "marionette.port": 0,
  // permissions.request() succeeds without its prompt, which headless cannot click.
  // It still needs a real click, so the path through the page is the real one.
  "extensions.webextOptionalPermissionPrompts": false,
  // A fixed address for the extension pages.
  "extensions.webextensions.uuids": JSON.stringify({ [EXTENSION_ID]: UUID }),
  // No traffic to the outside: only the local test server.
  "network.proxy.type": 1,
  "network.proxy.http": "127.0.0.1",
  "network.proxy.http_port": 9,
  "network.proxy.ssl": "127.0.0.1",
  "network.proxy.ssl_port": 9,
  "network.captive-portal-service.enabled": false,
  "network.connectivity-service.enabled": false,
  "app.update.disabledForTesting": true,
  "browser.shell.checkDefaultBrowser": false,
  "browser.aboutwelcome.enabled": false,
  // console.error() in extension pages goes to the process output; see extensionErrors.
  "devtools.console.stdout.content": true,
  "datareporting.policy.dataSubmissionEnabled": false,
  "toolkit.telemetry.reportingpolicy.firstRun": false,
};

/** Polls until `check` returns something truthy, and returns that. */
export async function waitFor(what, check) {
  const end = Date.now() + TIMEOUT_MS;
  for (;;) {
    let last;
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`, { cause: last });
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** `extra` prefs are added to the throwaway profile. */
export async function launch(extra = {}) {
  const profile = await mkdtemp(join(tmpdir(), "foxtra-e2e-"));
  const prefs = Object.entries({ ...PREFS, ...extra })
    .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
    .join("\n");
  await writeFile(join(profile, "user.js"), prefs);

  let output = "";
  const child = spawn(
    BINARY,
    [
      "--headless",
      "--no-remote",
      "--marionette",
      "--profile",
      profile,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      // Lets the test open extension pages and read the browser's own error console.
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    },
  );
  const exited = new Promise((resolve) => child.once("close", resolve));
  const collect = (chunk) => {
    output += chunk;
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", collect);

  let socket;
  let marionette;
  let version;
  const close = async () => {
    socket?.close();
    marionette?.close();
    if (child.exitCode === null && child.signalCode === null && child.pid) child.kill();
    const force = setTimeout(() => child.kill("SIGKILL"), 10_000);
    if (child.pid) await exited;
    clearTimeout(force);
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  };

  try {
    const port = await waitFor("Firefox to listen", async () => {
      if (child.exitCode !== null) throw new Error(`Firefox exited:\n${output}`);
      if (!output.includes("WebDriver BiDi listening on")) return null;
      return Number(await readFile(join(profile, "MarionetteActivePort"), "utf8"));
    });
    marionette = await connectMarionette(port, TIMEOUT_MS);
    // One session for both protocols: it is created here and BiDi then joins it.
    const { capabilities } = await marionette.send("WebDriver:NewSession", { webSocketUrl: true });
    version = capabilities.browserVersion;
    await marionette.send("Marionette:SetContext", { value: "chrome" });
    socket = new WebSocket(capabilities.webSocketUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(new Error("No BiDi connection"));
    });
  } catch (error) {
    await close();
    throw error;
  }

  let nextId = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const call = pending.get(message.id);
    pending.delete(message.id);
    if (message.type === "success") call?.resolve(message.result);
    else call?.reject(new Error(`${call.method}: ${message.error}: ${message.message}`));
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => reject(new Error(`${method}: no answer`)), TIMEOUT_MS);
      const done = (settle) => (value) => {
        clearTimeout(timer);
        settle(value);
      };
      pending.set(id, { method, resolve: done(resolve), reject: done(reject) });
      socket.send(JSON.stringify({ id, method, params }));
    });

  /** Runs `fn(...args)` in the context; args and result travel as JSON. */
  async function evaluate(context, fn, ...args) {
    const reply = await send("script.evaluate", {
      expression: `(async () => JSON.stringify(await (${fn})(...${JSON.stringify(args)})) ?? "null")()`,
      target: { context },
      awaitPromise: true,
    });
    if (reply.type === "exception") throw new Error(reply.exceptionDetails.text);
    return JSON.parse(reply.result.value);
  }

  const tree = async () => (await send("browsingContext.getTree")).contexts;
  /** Runs `fn` in the browser window, with access to Firefox's internals. */
  const inBrowser = async (fn, ...args) => {
    const script = `return (${fn})(...arguments)`;
    return (await marionette.send("WebDriver:ExecuteScript", { script, args })).value;
  };

  /** Opens a tab. Extension pages cannot be navigated to over BiDi, so the browser does it. */
  async function open(url) {
    const known = new Set((await tree()).map((c) => c.context));
    await inBrowser((address) => {
      const { gBrowser } = Services.wm.getMostRecentWindow("navigator:browser");
      gBrowser.selectedTab = gBrowser.addTrustedTab(address);
    }, url);
    const context = await waitFor(`a tab for ${url}`, async () => {
      return (await tree()).find((c) => !known.has(c.context) && c.url === url)?.context;
    });
    await waitFor(`${url} to load`, () =>
      evaluate(context, () => document.readyState === "complete"),
    );
    return context;
  }

  /** A real click, which Firefox counts as user input. */
  async function click(context, selector) {
    const { result } = await send("script.evaluate", {
      expression: `(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        element.scrollIntoView({ block: "center" });
        return element;
      })()`,
      target: { context },
      awaitPromise: false,
    });
    const origin = { type: "element", element: { sharedId: result.sharedId } };
    await send("input.performActions", {
      context,
      actions: [
        {
          type: "pointer",
          id: "mouse",
          actions: [
            { type: "pointerMove", x: 0, y: 0, origin },
            { type: "pointerDown", button: 0 },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
  }

  async function type(context, text) {
    const actions = [...text].flatMap((value) => [
      { type: "keyDown", value },
      { type: "keyUp", value },
    ]);
    await send("input.performActions", {
      context,
      actions: [{ type: "key", id: "keyboard", actions }],
    });
  }

  let forgotten = 0;
  /** Uncaught errors and console errors of the extension, from all its pages and scripts. */
  const extensionErrors = async () => {
    const uncaught = await inBrowser((origin) => {
      return (
        Services.console
          .getMessageArray()
          .filter(
            (m) => m instanceof Ci.nsIScriptError && !(m.flags & Ci.nsIScriptError.warningFlag),
          )
          .filter((m) => `${m.sourceName} ${m.errorMessage}`.includes(origin))
          // Firefox's note when a page is reloaded or closed while a browser call is still
          // on its way. Nothing is left to receive the answer.
          .filter(
            (m) =>
              !/^Promise (resolved|rejected) (while context is inactive|after context unloaded)/.test(
                m.errorMessage,
              ),
          )
          .map((m) => `${m.errorMessage} (${m.sourceName}:${m.lineNumber})`)
      );
    }, EXTENSION_URL);
    // The test pages have no scripts, so every console.error line is the extension's.
    return [
      ...uncaught,
      ...(output.slice(forgotten).match(/^console\.(error|assert):.*$/gm) ?? []),
    ];
  };

  /** Drops what was logged so far, after a test has made errors on purpose. */
  const forgetErrors = async () => {
    forgotten = output.length;
    await inBrowser(() => Services.console.reset());
  };

  /** A PNG of the browser window, as base64. */
  const screenshot = async () => (await marionette.send("WebDriver:TakeScreenshot")).value;

  return {
    version,
    send,
    evaluate,
    inBrowser,
    open,
    click,
    type,
    extensionErrors,
    forgetErrors,
    screenshot,
    close,
    output: () => output,
  };
}
