# Privacy policy

This describes what Foxtra stores and sends. It is written from the code of
this repository.

## Summary

- Foxtra has no server. Its code makes **no network requests**: no `fetch`, no
  `XMLHttpRequest`, no remote scripts, styles, fonts or images, no favicon
  loading, no statistics and no crash reports.
- Data is stored in Firefox on your computer.
- Settings go to Firefox Sync **only if you switch sync on** (off by default).
- Files and the clipboard are written only when you click.

## Web pages that Firefox loads for you

Some features open tabs with addresses that you saved or that were open before:
restoring sessions, saved groups, group templates, snoozed tabs, saved pages and
undo of closed tabs. Firefox then loads these websites as usual. A snoozed tab
opens at the time you chose, without a new click.

## What Foxtra reads

Depending on the features you switch on, Foxtra reads tab addresses and titles,
tab groups and containers, and recently closed tabs. Two features use access to
all websites:

- **Protect unsaved forms** runs a script in web pages. It looks at form fields
  to see if you changed them. Only "changed" or "not changed" leaves the page.
  The text you type is not stored.
- **Sidebar previews** takes small pictures of tabs. They are kept in memory
  only and are gone when the sidebar closes.

## Data on your computer (`browser.storage.local`)

This data stays after a restart of Firefox. Words in `<...>` are placeholders.

| Key                                                                            | Content                                                                                                                                                                 | How long, and how to delete                                                                                    |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `enabled:<feature>`                                                            | Is the feature on                                                                                                                                                       | Until reset                                                                                                    |
| `<feature>.<setting>`                                                          | Your settings. Some hold addresses or site names: kept pages and saved pages (`forgotten-tabs.keep`, `forgotten-tabs.saved`), group templates, group rules, muted sites | Until you edit or reset them                                                                                   |
| `<feature>.siteRules`                                                          | Website names where a feature is on or off                                                                                                                              | Until you edit or reset them                                                                                   |
| `popup.layout`, `popup.welcomeDone`, `changelog.lastSeen`, `core.badgeEnabled` | Popup layout, welcome screen done, last change list you saw, badge on or off                                                                                            | Kept. Reset does not change them                                                                               |
| `core.safeMode`                                                                | Safe mode on or off                                                                                                                                                     | Kept                                                                                                           |
| `core.schemaVersion`                                                           | Version of the data format                                                                                                                                              | Kept                                                                                                           |
| `sessions-save.list`, `sessions-save.session.<id>`                             | Saved sessions: tab addresses and titles, pinned and active state, container, group names and colors, time                                                              | Automatic copies: only the number you set is kept. **Sessions you saved yourself cannot be deleted in Foxtra** |
| `tab-groups-saved.list`                                                        | Saved groups: name, color, tab addresses and titles                                                                                                                     | Until you press Delete in the popup                                                                            |
| `tab-snooze.items`                                                             | Snoozed tabs: address, title, container, position, wake time                                                                                                            | Until the tab opens again                                                                                      |
| `core.profiles`                                                                | Your profiles: names and copies of settings, including addresses in them                                                                                                | Until you delete the profile                                                                                   |
| `core.backups`                                                                 | Up to 5 earlier copies of your settings, including addresses in them                                                                                                    | The oldest is replaced. **No delete button.** Reset does not remove them                                       |
| `core.errors`                                                                  | Last 50 errors: feature, time, error type, short fixed text. No page content or addresses                                                                               | The oldest is replaced. No delete button                                                                       |
| `core.install`                                                                 | Last install or update: type and version numbers                                                                                                                        | Replaced at the next update                                                                                    |
| `core.sync.on`, `core.sync.error`, `core.sync.seen`                            | Sync switch, last sync problem, copy of the last synced settings                                                                                                        | The last two are removed when you switch sync off                                                              |

Sessions, saved groups and snoozed tabs do not save private tabs.

Foxtra can also read `browser.storage.managed`: settings that an organization
sets for its computers. Foxtra never writes it.

## Data until Firefox closes (`browser.storage.session`)

Foxtra uses this for short-lived data. Some of it is removed earlier, for
example after an undo or when the feature is switched off.

| Key                                                                                            | Content                                                                  |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `forgotten-tabs.closed`, `tab-close-rules.closed`, `tab-duplicates.closed`, `tab-limit.closed` | Tabs that Foxtra closed, for undo: address, title, container, position   |
| `sessions-restore.report`                                                                      | Result of the last restore, with addresses of tabs that did not open     |
| `tab-mute-rules.state`                                                                         | Muted tab numbers, and site names where you unmuted a tab                |
| `tab-groups-by-domain.groups`, `.left` and `tab-groups-by-rules.groups`, `.left`               | Group and tab numbers with the site name or rule name                    |
| `tab-groups-merge.undo`, `merge-windows.moves`, `tabs-move-window.undo`                        | Tab, window and group numbers and positions, with group names and colors |
| `tab-sort.saved`                                                                               | Tab order before sorting (numbers)                                       |
| `tab-group-names.done`, `tab-group-collapse.opened`                                            | Group numbers and times                                                  |
| `tab-duplicate-warning.new`, `tab-form-guard:dirty`                                            | Tab numbers: new tabs, and tabs with unsaved input                       |
| `tab-limit.told`, `tab-unload-inactive.clock`                                                  | Which windows got a warning; times of the last check                     |
| `badge.claims`                                                                                 | Text and color on the toolbar button                                     |
| `core.running`, `core.pendingEnable`, `core.alarm:<name>`                                      | Running features, features waiting for a permission, alarm times         |

## Data kept with tabs

Firefox lets an extension attach values to a tab. Foxtra stores `tab-lock` (the
tab is locked) and `tree` (random ids that keep the sidebar tab tree). Firefox
keeps them with the tab. Unlock removes `tab-lock`.

## Firefox Sync (`browser.storage.sync`)

Only when you switch on **Sync settings**. Firefox sends this through your
Firefox account:

- which features are on,
- their settings and site rules, **including the addresses and site names in
  them** (for example saved pages, kept pages, templates, muted sites),
- the data format version.

Saved sessions, saved groups, snoozed tabs, profiles, backups and logs are not
synced.

Switching sync off stops syncing. It **does not delete** the data already in
your Firefox account. A reset while sync is on also resets the synced settings.

## Files and clipboard

- **Export settings** saves `foxtra-settings.json`: which features are on,
  settings, site rules, version numbers and time. You can uncheck settings that
  may be private.
- **Import settings** reads a file that you choose.
- Copy links, copy tab groups and copy diagnostics report write to the
  clipboard. The diagnostics report has versions, operating system, permissions,
  enabled features and errors. It has no addresses.

## Permissions

Required, given at install:

| Permission  | Why                                                                  |
| ----------- | -------------------------------------------------------------------- |
| `activeTab` | See the current tab when you open Foxtra, for example for site rules |
| `alarms`    | Timed work, for example snoozed tabs and automatic saves             |
| `menus`     | Menu of the toolbar button                                           |
| `storage`   | Store the data above                                                 |

Optional, asked when you switch on a feature that needs it:

| Permission      | Why                                                                                   |
| --------------- | ------------------------------------------------------------------------------------- |
| `cookies`       | Containers: open a tab again in its container. Foxtra does not read or change cookies |
| `notifications` | Warnings for duplicate tabs and the tab limit                                         |
| `scripting`     | The script of **Protect unsaved forms**                                               |
| `sessions`      | Recently closed tabs, locked tabs, sidebar tab tree                                   |
| `tabGroups`     | Tab group features                                                                    |
| `tabs`          | Read tab addresses and titles                                                         |
| `<all_urls>`    | **Protect unsaved forms** and **Sidebar previews**                                    |

## Data collection declaration

The manifest declares `data_collection_permissions: { "required": ["none"] }`.
Foxtra's code sends nothing to its developer or to any server. The only way it
moves data off your computer by itself is Firefox Sync, after you switch it on.

## Delete your data

- Reset (options page) switches features off and clears settings and site
  rules (saved pages and kept pages too). It keeps saved sessions, saved
  groups, snoozed tabs, profiles, backups and logs.
- To remove the rest, remove Foxtra in the Firefox add-ons manager. Foxtra has
  no code that runs on removal. What is deleted then is up to Firefox. Data in
  Firefox Sync is not deleted by Foxtra, so reset with sync on before you
  remove it.

## Changes and contact

Changes to this policy are in the history of this file. Questions:
[open an issue](https://github.com/nvmchris/foxtra/issues).
