# Foxtra user guide

Foxtra is a Firefox extension with many small features. Every feature is off at
first. You switch on only what you want.

## Install

There is **no release yet**. Foxtra is not on addons.mozilla.org, and there is no
file to download. You have to build it yourself.

You need Firefox 140 or newer and Node.js 24.

1. Download the source code of this repository.
2. In its folder, run `npm install` and then `npm start`.

`npm start` opens Firefox with a separate, temporary profile. Foxtra is already
loaded there.

To try it in another profile, run `npm run build`. Open `about:debugging`, choose
"This Firefox", then "Load Temporary Add-on", and pick `dist/manifest.json`.
Firefox removes a temporary add-on when you close it.

## The popup

Click the Foxtra button in the toolbar.

![The Foxtra popup with actions and lists for the features that are on](images/popup.png)

- On the first run it offers three presets: **Organize tabs**, **Find tabs** and
  **Tab habits**. A preset switches several features on at once. You can skip it,
  and the **Presets** button shows it again.
- **This site** has switches for features that have rules per website.
- Below are the buttons and lists of the features that are on.
- **Arrange actions** moves or hides the buttons.
- **Options** opens the settings.

Right-click the toolbar button to run actions or to switch safe mode. Safe mode
stops all features until you switch it off.

## Settings

Open them with **Options** in the popup.

![The settings page with feature switches grouped by topic](images/settings.png)

- Use the switch of a feature to turn it on or off. The search field finds
  settings.
- When a feature needs a permission, Firefox asks you at that moment. If you say
  no, the feature stays off.
- Each feature lists its permissions. **Remove permission** takes one back and
  stops the features that need it.

Further down the page you find:

| Part               | What it does                                                                         |
| ------------------ | ------------------------------------------------------------------------------------ |
| Safe mode          | Stops all features. Your choices are kept                                            |
| Site rules         | Allow or block a feature for a domain and its subdomains                             |
| Keyboard shortcuts | Set or remove shortcuts                                                              |
| Profiles           | Keep different sets of switches, settings and site rules                             |
| Firefox Sync       | Syncs switches, settings and site rules. Off at first. Saved sessions are not synced |
| Import and export  | Save your settings to a file, or load them. An import shows the changes first        |
| Backups            | Earlier copies of your settings                                                      |
| Reset              | Back to the defaults. Saved sessions and other saved data are kept                   |
| Storage usage      | How much space is used, and a button to clear cached data                            |
| Diagnostics        | Version, running features and recent errors. Nothing is sent                         |

You can also switch the toolbar badge on or off, and read what is new.

## Sidebar

Switch on [Tab sidebar](#tab-sidebar). Then open the sidebar in Firefox and
choose "Foxtra Tabs". It does not open by itself.

![The sidebar with pinned tabs, tabs and a named tab group](images/sidebar.png)

- Click a tab to go to it. Pinned tabs are on top.
- Type in **Filter tabs**, or press **Audible** or **Pinned**.
- Drag tabs to move them. Drop a tab on another tab to put it below that tab.
- Select several tabs with Ctrl or Shift. Then pin or close them.

## Keyboard shortcuts

Foxtra has two commands. **Neither has a key at first.** Set one under
**Keyboard shortcuts** in the settings:

- Open the Foxtra popup
- Switch to the last used tab (needs
  [Return to the last used tab](#return-to-the-last-used-tab))

Firefox does not tell Foxtra about clashes with Firefox or other add-ons.

In the sidebar:

| Keys                 | What they do                                                  |
| -------------------- | ------------------------------------------------------------- |
| Up, Down             | Move through the tabs. With Shift: select                     |
| Right, Left          | Open or close a branch                                        |
| Enter                | Go to the tab                                                 |
| Space                | Select the tab                                                |
| Alt and an arrow key | Move the tab                                                  |
| Shift+F10            | Tab menu (with [Sidebar context menu](#sidebar-context-menu)) |

## Permissions

Foxtra always has four permissions: storage (keep your settings), alarms (timers),
menus (the right-click menus) and activeTab (the tab you are on, when you use
Foxtra there). All others are asked only when a feature needs them. They are
listed with each feature below, with the names the settings page uses:

| Permission                                | Why                                                         |
| ----------------------------------------- | ----------------------------------------------------------- |
| Read tab titles and addresses             | See which pages your tabs show                              |
| Manage tab groups                         | Create, name and colour tab groups, or keep them            |
| Recently closed tabs                      | List and reopen closed tabs, and keep data with a tab       |
| Container tabs (Firefox calls it cookies) | Reopen a tab in its container. Website cookies are not read |
| Show notifications                        | Show a short message on screen                              |
| Run scripts on pages                      | Add a small script to web pages                             |
| Access to all websites                    | Read and change all websites                                |

## Features

To switch a feature on, open the settings and use its switch.

## Tabs

### Tabs playing sound

The popup lists the tabs that play sound. Mute them or jump to them. Private tabs
are not listed.

Permissions: Read tab titles and addresses.

### Forgotten tabs

The popup lists tabs you have not used for some days (7 at first). Keep, save or
close each one. You also see your saved pages. The kept list and the saved list
hold 200 pages each.

Permissions: Read tab titles and addresses, Container tabs.

### Merge windows

A popup button moves the tabs of all other normal windows into one window. You can
undo it. Private windows are never merged.

Permissions: Manage tab groups.

### Reopen closed tabs

The popup lists recently closed tabs, so you can open them again.

Permissions: Recently closed tabs, Read tab titles and addresses.

### Close tabs by rule

Popup buttons close tabs to the left or right, tabs of the same domain, or tabs
not used for some days (7 at first). Pinned, active, playing and locked tabs stay.
With [Protect unsaved forms](#protect-unsaved-forms) on, tabs with unsaved input
stay too. You can reopen closed tabs.

Permissions: Read tab titles and addresses, Container tabs.

### Warn about duplicate tabs

A notification appears when a new tab opens a page that is already open. Click it
to switch there. No tab is closed. Private windows are left out. It has site
rules.

Permissions: Read tab titles and addresses, Container tabs, Show notifications.

### Find duplicate tabs

The popup lists tabs that show the same page. Closing the extra copies keeps one,
and every pinned, active, playing or locked tab. A setting ignores the part of an
address after `#`. Private windows are left out.

Permissions: Read tab titles and addresses, Container tabs.

### Protect unsaved forms

Notices when you typed into a form and did not send it. Other Foxtra features then
keep that tab. Some rich editors are missed. Forms in embedded frames can be
missed too. It does not stop you or Firefox from closing a tab.

Permissions: Run scripts on pages, Access to all websites.

### Limit open tabs

Tells you when you have more tabs than your limit (20 at first, per window or in
total). The popup lists the tabs you used least recently. Nothing is closed unless
you choose it. Private windows do not count.

Permissions: Read tab titles and addresses, Container tabs, Show notifications.

### Lock tabs

Lock a tab from the popup, and Foxtra will not close it. Firefox still can. The
lock stays after a session restore.

Permissions: Recently closed tabs.

### Mute sites by rule

Mutes tabs of the sites you list, with their subdomains. A tab you unmute stays
unmuted for that site. Private windows are left alone.

Permissions: Read tab titles and addresses.

### Search open tabs

Find an open tab in the popup by title or address. It shows up to 50 results.
Private windows are not searched.

![Searching for "recipe" lists two matching tabs](images/search.png)

Permissions: Read tab titles and addresses.

### Snooze tabs

Closes a tab and opens it again at the time you choose, also after a restart of
Firefox. Only web pages can be snoozed, not private or locked tabs. Snoozed tabs
wait while the feature is off.

Permissions: Read tab titles and addresses, Container tabs.

### Sort tabs

Sorts the tabs of the window by title, domain or last use. Pinned tabs stay in
front, tab groups are not changed, and you can restore the old order.

Permissions: Read tab titles and addresses.

### Tab statistics

The popup counts open tabs by domain, window and age. Private windows are left
out.

Permissions: Read tab titles and addresses.

### Unload inactive tabs

Unloads tabs you have not used for some time (60 minutes at first) to save memory.
A tab loads again when you open it. Pinned, locked and playing tabs are kept. It
has site rules.

**You can lose typed text.** [Protect unsaved forms](#protect-unsaved-forms) helps,
but it misses some input. The idle time starts again after the computer sleeps.

Permissions: Read tab titles and addresses.

### Unload tabs manually

Popup buttons unload the selected tabs or all other tabs. The active tab, pinned,
locked and playing tabs and tabs with unsaved forms are kept. Unsaved forms are
known only with [Protect unsaved forms](#protect-unsaved-forms).

Permissions: Read tab titles and addresses.

### Copy tabs as links

Copy the selected tabs, or all tabs of the window, as text, Markdown or HTML.

Permissions: Read tab titles and addresses.

### Choose the tab to focus after closing

When you close the active tab, go to the left one, the right one, the tab that
opened it (at first) or the last used one.

Permissions: none.

### Return to the last used tab

A keyboard shortcut goes back to the tab you used before. You have to
[set the shortcut](#keyboard-shortcuts) yourself. A setting lets it switch between
windows too.

Permissions: none.

### Move tabs between windows

Moves the selected tabs to a new or another normal window, from the popup. You can
undo the last move.

Permissions: Manage tab groups.

### Choose where new tabs open

New tabs open next to the current tab (at first), at the end or at the start.

Permissions: none.

## Tab groups

These features use the tab groups of Firefox.

### Collapse inactive tab groups

Collapses groups you have not used for some time (30 minutes at first). The group
with the active tab stays open.

Permissions: Manage tab groups.

### Name and color tab groups

Gives groups made by domain or rule a name and a color. Names you set yourself are
not changed.

Permissions: Manage tab groups.

### Group tabs by domain

Puts ungrouped tabs of one domain into a group (from 2 tabs at first). Your own
groups are not changed. The groups stay when you switch this off.

Cannot be on together with [Group tabs by custom rules](#group-tabs-by-custom-rules).

Permissions: Read tab titles and addresses.

### Group tabs by custom rules

Groups tabs that match your rules, one per line, like `example.com` or
`example.com/docs/*`. The first matching rule wins. Your own groups are not
changed.

Cannot be on together with [Group tabs by domain](#group-tabs-by-domain).

Permissions: Read tab titles and addresses.

### Export a tab group as links

Copies the links of a group, with its name, as Markdown or HTML.

Permissions: Read tab titles and addresses, Manage tab groups.

### Merge tab groups with the same name

Merges groups with the same name, from the popup. Across windows it asks first.
You can undo until Firefox restarts. Private windows are left out.

Permissions: Read tab titles and addresses, Manage tab groups.

### Save and reopen tab groups

Saves a group on this computer. Open it again or delete it from the popup. Private
groups are never saved.

Permissions: Read tab titles and addresses, Manage tab groups.

### Search in tab groups

Finds tabs in your groups from the popup, and opens a collapsed group to show one.

Permissions: Read tab titles and addresses, Manage tab groups.

### Sort tab groups

Sorts the groups of the window by name, last use or size. The groups move behind
the ungrouped tabs.

Permissions: Read tab titles and addresses, Manage tab groups.

### Tab group templates

Opens a fixed set of addresses as a group, from the popup. Write templates in the
settings, one per line: `Name | https://a.example https://b.example`.

Permissions: Manage tab groups.

### Unload a tab group

Unloads the tabs of a group. The active tab, pinned, locked and playing tabs,
pages with unsaved forms (with that protection on) and non-web pages are kept.

Permissions: Read tab titles and addresses, Manage tab groups.

## Sessions

A session is all your normal windows with their tabs. Sessions stay on this
computer. Private windows are never saved. Foxtra has no button to delete a
session you saved yourself.

### Save sessions automatically

Saves a session every 10 minutes (you can change this), if something changed.
10 automatic copies are kept at first. Sessions you saved yourself are kept.

Permissions: Read tab titles and addresses, Container tabs, Manage tab groups.

### Restore a saved session

Opens a saved session as new windows. Tabs load only when you open them.

Permissions: Container tabs, Manage tab groups.

### Save windows as a session

A popup button saves all normal windows with tab order, pinned tabs, groups and
containers.

Permissions: Read tab titles and addresses, Container tabs, Manage tab groups.

## Sidebar features

The first four need [Tab sidebar](#tab-sidebar), the last one in this list.

### Compact sidebar rows

Sets the height of the sidebar rows, from 24 (at first) to 48 pixels.

Permissions: none.

### Sidebar context menu

Right-click a tab in the sidebar, or press Shift+F10: close, pin, duplicate, move
to a new window, reload, mute.

Permissions: Read tab titles and addresses.

### Tab previews in sidebar

Shows a picture of a tab while the pointer or the keyboard is on it. The pictures
are kept in memory only.

Permissions: Read tab titles and addresses, Access to all websites.

### Tab groups in sidebar

Shows tab groups with their name and color in the sidebar.

Permissions: Manage tab groups.

### Tab sidebar

Shows the tabs of this window in the sidebar. See [Sidebar](#sidebar).

Permissions: Read tab titles and addresses, Recently closed tabs.
