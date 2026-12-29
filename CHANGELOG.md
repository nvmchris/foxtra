# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- German translation (awaiting review by a native speaker)

- Dates, numbers, lists and plurals follow your locale, and texts such as "Moved 1 tabs" are fixed
- A user guide with screenshots (docs/user-guide.md), made again with `npm run screenshots`
- Right-to-left support: when Firefox's interface runs from right to left, the popup, settings, changelog and sidebar are mirrored, including the sidebar's arrow keys, while tab titles and addresses keep their own direction
- Popup, sidebar and settings pages work at 200 percent text size: text grows with the font size and wraps instead of being cut off, and a cut off tab title is shown in full as a tooltip

- Save sessions automatically at an interval you choose, keeping a set number of copies; unchanged sessions are not saved again (off by default)
- Return to the last used tab with a keyboard shortcut, optionally across windows (off by default; no shortcut is set by default)
- Project setup and plan
- Features can be switched on and off without restarting Firefox
- Switching a feature on asks for the permissions it needs
- A feature stops when you remove a permission it needs
- Recent feature errors are kept locally, without page content or addresses
- Features that cannot work together are not switched on at the same time
- Settings are kept, and converted when their format changes in an update
- An options page lists every feature by category, with a switch and its status, and a safe mode switch
- Feature settings are edited on the options page: switch, text, number, select or list, with an inline error for invalid input
- Settings and the feature selection can be exported to a JSON file from the options page
- A toolbar popup lists the features that are on, with a button to the options
- Features that are on can add buttons to the toolbar popup; unavailable ones are disabled with the reason
- Foxtra can detect tabs with unsaved form input, for closing and unloading features to leave alone; only a yes or no per tab is stored
- Tabs of one domain can be grouped together (off by default; asks for the Tabs permission; groups stay when switched off)
- Tab sidebar lists the tabs of the window, pinned tabs first (off by default)
- The options page has a search field that filters features by name or description
- The options page address can name a feature after `#` to open and focus that feature
- Each feature lists its permissions in plain words, shows whether each is granted, and lets you remove one
- The options page lets you add, edit and remove site rules for features that use them
- The options page can change and restore keyboard shortcuts, with a preview before saving
- After an update, the options page links to a What's new page with the changelog
- A setting changed on the options page can be undone from a short message
- The options page has a diagnostics report with the version, enabled features and recent errors, copied without private data
- The toolbar popup shows the current site, where features with site settings can be switched off
- The toolbar popup actions can be reordered and hidden from the keyboard; the choice is saved
- Features can show a short text on the toolbar button; the most recent one is shown, and it can be turned off
- The toolbar icon matches the light or dark theme
- The toolbar icon's right-click menu has the actions of the features that are on, and a switch to pause all features
- The toolbar popup can be used with the arrow keys
- The settings are backed up before updates convert them and before they are replaced; the last five backups can be restored on the options page
- Settings can be imported from an exported file: it is checked and converted first, and the changes are shown before you apply them
- One feature or everything can be reset to the defaults, after a confirmation that lists what will be lost
- Settings profiles can be created, renamed, deleted and switched; switching starts and stops the matching features
- The options page shows how much each feature stores, and can clear cached data per feature
- Settings set by an organization through managed storage override your own and are marked as locked
- Settings, the feature selection and site rules can be synced with Firefox Sync (off by default)
- All normal windows can be saved as a session, with tab order, pinned tabs, groups and containers (off by default; asks for the Tabs, Cookies and Tab groups permissions; private windows are never saved)
- Tabs can be locked from the toolbar popup, so that Foxtra does not close them (off by default; asks for the Sessions permission)
- Duplicate tabs of all windows are listed in the toolbar popup, where extra copies can be closed and reopened (off by default; asks for the Tabs and Cookies permissions; pinned tabs are kept)
- A notification warns when a new tab opens a page that is already open, and switches to that tab when clicked; sites can be excluded (off by default; asks for the Tabs, Cookies and Notifications permissions)
- Tabs left or right of the current one, of its domain or unused for a set number of days can be closed from the toolbar popup, which shows the count first and can reopen them (off by default; asks for the Tabs and Cookies permissions)
- A tab can be snoozed from the toolbar popup and returns at the chosen time, also after a restart (off by default; asks for the Tabs and Cookies permissions; private tabs cannot be snoozed)
- The number of open tabs can be limited per window or in total: a notification says when it is exceeded and the toolbar popup offers tabs to close, nothing closes by itself (off by default; asks for the Tabs, Cookies and Notifications permissions)
- Tabs of listed sites are muted by default; a tab you unmute stays unmuted (off by default; asks for the Tabs permission)
- Tabs can be grouped by custom rules: a domain or URL pattern, first matching rule wins (off by default; asks for the Tabs permission; cannot be on together with grouping by domain)
- Tab groups can be collapsed after a set idle time, the group with the active tab stays open (off by default; asks for the Tab groups permission)
- Groups made by domain or rule can get a name and a color automatically; names you set are kept (off by default; asks for the Tab groups permission)
- Tab groups can be saved and reopened from the toolbar popup (off by default; asks for the Tabs and Tab groups permissions; private groups are never saved)
- Tabs in groups can be searched from the toolbar popup, which opens a collapsed group to show the result (off by default; asks for the Tabs and Tab groups permissions)
- A whole tab group can be unloaded from the toolbar popup, except the active tab and protected tabs (off by default; asks for the Tabs and Tab groups permissions)
- Tab groups can be sorted by name, last use or size from the toolbar popup (off by default; asks for the Tabs and Tab groups permissions)
- A tab group can be copied as Markdown or HTML links with its name, from the toolbar popup (off by default; asks for the Tabs and Tab groups permissions)
- Tab groups with the same name can be merged from the toolbar popup, across windows after a confirmation, and the merge undone (off by default; asks for the Tabs and Tab groups permissions)
- Tab group templates open a fixed set of addresses as a group from the toolbar popup and are edited on the options page (off by default; asks for the Tab groups permission)
- A feature that lacks access can be granted it from the toolbar popup in one click
- On first run the toolbar popup offers feature presets; they can be skipped and opened again later
- Search open tabs by title or address from the toolbar popup (off by default)
- Tabs you have not used for a while can be discarded to save memory; pinned tabs, tabs playing sound and tabs with detected unsaved form input are kept
- Selected tabs or all other tabs can be unloaded from the toolbar popup; the active tab, pinned and playing tabs and tabs with unsaved forms are kept (off by default; asks for the Tabs permission)
- Tabs of the current window can be sorted by title, domain or last use from the toolbar popup, and the previous order restored; pinned tabs and tab groups stay as they are (off by default; asks for the Tabs permission)
- New tabs can open next to the current tab, at the end, or at the start (off by default)
- The tab to focus after closing the active one can be chosen: left, right, opener or last used (off by default)
- Selected tabs or all tabs of a window can be copied as text, Markdown or HTML from the toolbar popup (off by default; asks for the Tabs permission)
- Selected tabs can be moved to a new or another window from the toolbar popup, and the move undone; groups are kept and private and normal windows are never mixed (off by default; asks for the Tab groups permission)
- The tabs of all normal windows can be merged into one from the toolbar popup, keeping pinned tabs and groups, and the merge undone (off by default; asks for the Tab groups permission)
- The toolbar popup counts open tabs by domain, window and age, locally (off by default; asks for the Tabs permission)
- Tabs playing sound are listed in the popup, with buttons to mute them or jump to them (off by default; asks for the Tabs permission)
- Recently closed tabs are listed with title and time in the toolbar popup and can be reopened; private tabs are never listed (off by default; asks for the Sessions and Tabs permissions)
- The toolbar popup lists tabs unused for a set number of days, to keep, save or close each; closed ones can be reopened (off by default; asks for the Tabs and Cookies permissions)
- A saved session can be restored as new windows from the toolbar popup; tabs load only when opened, and a failing tab is listed without stopping the rest (off by default; asks for the Cookies and Tab groups permissions)
- Tab sidebar shows tabs as a tree: child tabs follow the tab that opened them, branches collapse, and the tree survives a restart (asks for the sessions permission)
- Tab sidebar filters tabs by text, audible and pinned state; Escape clears the filter
- Tab sidebar selects several tabs with Shift or Ctrl/Cmd click (or Space and Shift+arrows), then pins, unpins or closes them together. Firefox's own tab selection is not changed.
- Sidebar context menu for tabs: close, pin, duplicate, move to new window, reload and mute, by right click or Shift+F10 (off by default)
- Compact sidebar rows, off by default
- Move tabs in the sidebar tree by dragging them or with Alt and the arrow keys
- Tab groups show in the sidebar with their native name, color and collapse state (off by default; asks for the tab groups permission)
- Tab previews in the sidebar on hover or keyboard focus, kept in memory only (off by default; asks for access to all sites)
- High contrast (forced colors) mode keeps the sidebar's selection, drop position and tab group colors, and unavailable popup buttons, visible
- With reduced motion set, no feature animates

### Changed

- Bursts of events, such as closing many tabs at once, write to storage far less often

### Fixed

- The settings page no longer scrolls sideways at 200 percent text size in a narrow window
- Closing several tabs at once no longer fills the error list from the tab sidebar
- A very long page title can no longer freeze the tab search
- Tab sorting and its undo can no longer be triggered from a web page's content script
- Screen readers see the items of the sidebar tab menu as one menu
- Merging tab groups leaves a tab where it is if Firefox did not move it to the window of the group
- A setting too large for Firefox Sync no longer stops the other settings from syncing
- Merging tab groups across windows no longer loses tabs when the window they come from stays open
- Rebuilding the toolbar menu keeps the menu entries of other features
