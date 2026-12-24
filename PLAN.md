# Plan

## Summary

One extension that bundles small Firefox improvements as independent features.

## Principles

- Every feature is optional and off by default
- Local only: no accounts, no telemetry
- Minimal permissions, requested when needed
- Desktop Firefox 140+ first, Android later

## Stack

TypeScript, WebExtension Manifest V3, esbuild, Vitest, Biome, `web-ext`.
No UI framework until plain DOM code becomes a real problem.

## Milestones

- **v0.1 Core:** feature system, settings, popup, options, test setup
- **v0.2 Tabs:** tabs, tab groups, sessions, containers, command palette
- **v0.3 Pages:** reading, appearance, media, privacy, page tools
- **v0.4 Data:** bookmarks, history, downloads, notes, new tab page
- **v1.0 Release:** performance, accessibility, translations, Android, docs, store

## Non-goals

- Replacing a full ad blocker or password manager
- Chrome support
- Changing browser UI that extensions cannot reach
