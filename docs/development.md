# Developer guide

How to add a feature. Read [CONTRIBUTING.md](../CONTRIBUTING.md) first: it has
the branch rules and the definition of done. To install and test, see the
[README](../README.md).

## Where things are

| Path                                         | Content                                                            |
| -------------------------------------------- | ------------------------------------------------------------------ |
| `src/features/`                              | One file per feature (`*.content.ts`: content scripts)             |
| `src/registry.ts`                            | The list of shipped features                                       |
| `src/core/`                                  | Switching features on and off, settings, permissions, messages     |
| `src/shared/`                                | Code that several features use                                     |
| `src/popup/`, `src/options/`, `src/sidebar/` | The pages                                                          |
| `test/`                                      | Tests. `test/fake-browser.ts` is a small fake of the `browser` API |

## How a feature works

A feature is one object of type `Feature` ([src/core/feature.ts](../src/core/feature.ts)).
You do not write code for the options page or the popup: they read this object.

- The background page can be suspended at any time and wakes up again. Then
  `start` runs again. So `start` must be safe to run many times, and you must
  not keep important data in variables.
- Put browser event listeners in `listeners`, not in `start`. Only these can
  wake the background page.
- `stop` undoes what `start` did.

## The example

The example shows the number of open tabs on the toolbar button. It is a real
file, [src/examples/tab-counter.ts](../src/examples/tab-counter.ts), but it is
not shipped. A test checks that the code below is the same as the file.

<!-- file: src/examples/tab-counter.ts -->

```ts
// The example of docs/development.md. It is not in src/registry.ts, so it is not shipped.
import { claimBadge, releaseBadge } from "../badge";
import { type Feature, on } from "../core/feature";
import { send } from "../core/messaging";
import { getSetting, onSetting, setting } from "../core/settings";
import { t } from "../shared/i18n";

const ID = "tab-counter";

export const webOnly = setting(`${ID}.webOnly`, false, (value) => typeof value === "boolean");

declare module "../core/messaging" {
  interface Messages {
    "tab-counter/count": (data: null) => number;
  }
}

/** `closed`: Firefox can still list a tab while it tells us that the tab is gone. */
async function countTabs(closed?: number) {
  const onlyWeb = await getSetting(webOnly);
  const tabs = await browser.tabs.query({});
  return tabs.filter(
    (tab) => !tab.incognito && tab.id !== closed && (!onlyWeb || /^https?:/.test(tab.url ?? "")),
  ).length;
}

const show = async (closed?: number) =>
  claimBadge(ID, { text: String(await countTabs(closed)), color: "#5b5bd6" });

export const tabCounter: Feature = {
  id: ID,
  // Getters, because texts must not be read while this file loads.
  get name() {
    return t("tabCounterName");
  },
  get description() {
    return t("tabCounterDescription");
  },
  category: "tabs",
  // Needed to read the address of a tab.
  permissions: ["tabs"],
  settings: [
    {
      setting: webOnly,
      control: {
        type: "switch",
        get label() {
          return t("tabCounterWebOnly");
        },
      },
    },
  ],
  listeners: [
    on(
      () => browser.tabs.onCreated,
      () => show(),
    ),
    on(
      () => browser.tabs.onUpdated,
      (_tabId: number, change: { url?: string }) => (change.url ? show() : undefined),
    ),
    on(
      () => browser.tabs.onRemoved,
      (tabId: number) => show(tabId),
    ),
    onSetting(webOnly, () => show()),
  ],
  messages: {
    "tab-counter/count": () => countTabs(),
  },
  popup: {
    actions: [
      {
        id: `${ID}-count`,
        get label() {
          return t("tabCounterAction");
        },
        run: async () => t("tabCounterResult", await send("tab-counter/count", null)),
      },
    ],
  },
  start: () => show(),
  stop: () => releaseBadge(ID),
};
```

## Add a feature step by step

### 1. Create the file

Create `src/features/<id>.ts`. The id has lower case letters, digits and dashes.
It is part of storage keys, so never change it later. Set `id`, `name`,
`description`, `category`, `start` and `stop`.

Every text a user can see is a message in `static/_locales/en/messages.json`. Read
it with `t("key")`, or with `plural` for counts. In the feature object, use a getter
(`get name()`), because texts must not be read while the file loads. Tests fail on
text left in the code and on messages that nothing uses.

### 2. Register it

Add one line to `src/registry.ts`, in alphabetical order:

```ts
export { tabCounter } from "./features/tab-counter";
```

### 3. Ask for permissions

List them in `permissions`, and site access in `origins`. Foxtra asks the user
when the feature is switched on, and stops the feature if a permission is
removed.

Each one must also be in `optional_permissions` or `optional_host_permissions`
in `static/manifest.json`. A new one must also be in [PRIVACY.md](../PRIVACY.md);
a test checks this.

### 4. Add settings

Make each one with `setting(key, default, isValid)`. The key is
`<id>.<name>`. List it in `settings` with a control (`switch`, `text`,
`number`, `select` or `list`). Then export, import, backups, profiles, reset
and Firefox Sync include it.

Read with `getSetting`. React to changes with `onSetting` in `listeners`.

For rules per website, set `siteRules: true` and check them with `isAllowed`
from `src/core/site-rules.ts`.

### 5. Listen to events

Use `on(() => browser.tabs.onCreated, handler)`. The arrow function is needed
because some APIs do not exist before their permission is granted. For timed
work use `scheduleAlarm` and `onAlarm` from `src/core/alarms.ts`, not
`setTimeout`.

### 6. Send messages

Pages cannot call background code directly. Add the message type to `Messages`
with `declare module`, and a handler to `messages`. Send it with `send`. The
name starts with `<id>/`. A handler runs only while the feature is on. If a
content script can send the message (`sender.tab` is set), check the data.

### 7. Add to the popup

`popup.actions` adds buttons. `popup.section` adds a block that you draw
yourself. The popup can close at any time, so do longer work in the background
with a message.

### 8. Content scripts (only if you need them)

The example has none. See `src/features/tab-form-guard.ts`:

- Name the script `src/features/<id>.content.ts`. The build finds it.
- Add the `scripting` permission and the `origins`.
- Call `registerScripts` in `start`. The core removes the scripts on stop.
- Registered scripts only run in pages that load later.
- In the script, undo your changes with `onFeatureStopped` from
  `src/core/content.ts`.

### 9. Keep data

Settings are for choices of the user. For other data use
`browser.storage.local`, or `browser.storage.session` for data that must not
survive a browser restart. Start the key with `<id>.`, so that the storage
usage on the options page counts it. Keys named `<id>.cache.<name>` can be
cleared there. Add every new key to [PRIVACY.md](../PRIVACY.md).

If you change the shape of stored data, add a migration to
`src/core/migrations.ts`.

### 10. Report errors

Use `reportError(id, "what you tried", error)`. The text must be fixed text.
Never put page content or addresses in it.

### 11. Test it

Call `fakeBrowser()`, then `boot([yourFeature])`, and switch the feature on and
off. The fake does not have the whole API: add what you need in your test.

This is the test of the example
([test/tab-counter.test.ts](../test/tab-counter.test.ts); for your feature,
import from `../src/features/<id>`):

<!-- file: test/tab-counter.test.ts -->

```ts
import { expect, test, vi } from "vitest";
import { boot } from "../src/core/boot";
import { features } from "../src/core/features";
import { send } from "../src/core/messaging";
import { setSetting } from "../src/core/settings";
import { setEnabled } from "../src/core/state";
import { tabCounter, webOnly } from "../src/examples/tab-counter";
import { FakeEvent, fakeBrowser } from "./fake-browser";

test("counts tabs while it is on", async () => {
  const { browser } = fakeBrowser();
  // Add what the shared fake does not have.
  const onRemoved = new FakeEvent<[number]>();
  const setBadgeText = vi.fn(async (_badge: { text: string }) => {});
  Object.assign(browser, { action: { setBadgeText, setBadgeBackgroundColor: vi.fn() } });
  const rows = [
    { id: 1, url: "https://example.com/" },
    { id: 2, url: "about:blank" },
  ];
  Object.assign(browser.tabs, { onRemoved, rows });
  browser.permissions.granted.add("tabs");
  const badge = () => setBadgeText.mock.lastCall?.[0].text;

  const running = boot([tabCounter]);
  await setEnabled(tabCounter.id, true);
  await running.settled();
  expect(badge()).toBe("2");
  expect(await send("tab-counter/count", null)).toBe(2);

  await setSetting(webOnly, true);
  await vi.waitFor(() => expect(badge()).toBe("1"));

  await Promise.all(onRemoved.emit(1));
  expect(badge()).toBe("0");

  await setEnabled(tabCounter.id, false);
  await running.settled();
  expect(badge()).toBe("");
});

test("the example is not shipped", () => {
  expect(features.map(({ id }) => id)).not.toContain(tabCounter.id);
});
```

Then run the checks in the [README](../README.md#test).
