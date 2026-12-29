# Foxtra

A modular browser extension that improves everyday Firefox use: tabs, sessions,
privacy, reading, media, downloads and more. Every feature can be switched on or
off, and nothing leaves your browser.

> **Status:** early. Many features work, but there is no release yet. See [PLAN.md](PLAN.md) and the
> [issues](https://github.com/nvmchris/foxtra/issues).

## User guide

[What every feature does](docs/user-guide.md), with screenshots.

## Install and run

Needs Node.js 24 and Firefox 140 or newer.

```bash
npm install
npm start
```

`npm start` opens a separate Firefox profile with the extension loaded.

## Test

```bash
npm run lint
npm test
npm run build && npm run size   # size of every built script
npm run build && npm run lint:ext
npm run test:e2e   # builds, then drives the extension in a headless Firefox
npm run screenshots   # makes the pictures of the user guide again
```

`FIREFOX_BIN=/path/to/firefox` picks another Firefox for `test:e2e`. CI runs it on the
oldest supported ESR (140), the current ESR, release and beta; a failing beta does not
block.

## Performance

`npm run measure` builds and prints startup time and memory use, with no features and
with all of them on. It takes about 75 seconds, needs 4 GB of available memory and runs
one headless Firefox at a time with a throwaway profile. It is not part of `npm test`
or CI, because timings depend on the machine and on what else it is doing.

### Method

- "All features" grants every optional permission and switches every feature on.
  40 of 41 run: the two automatic grouping features conflict, so one stays off.
- Tabs are discarded tabs on 50 local host names, so no page is loaded.
- Start: the extension is reloaded 5 times. The time runs from the creation of the
  background page to the point where the stored settings are applied and every enabled
  feature's `start` has finished. It does not include Firefox's own startup, loading
  the add-on before the background page exists, or work a feature goes on with after
  `start` (such as reacting to tabs).
- Memory: the `memory` value of the extension process from
  `ChromeUtils.requestProcInfo()`, after the extension is idle and after garbage
  collection; the median of 3 readings. It includes the background page, one open
  extension page and anything else Firefox runs in that process. It does not include
  the parent process (where the tabs, the toolbar and `storage` live), web pages or
  content scripts, so it is not the whole cost of Foxtra.

### Results

2026-12-29, Firefox 162.0.2, Linux, the developer's everyday PC with other work running.
Range of the results of three runs:

| Measure                      | Tabs | No features | All features |
| ---------------------------- | ---: | ----------: | -----------: |
| Start, ms (median of 5)      |   10 |       28–31 |        51–58 |
| Start, ms (median of 5)      | 1000 |          28 |        86–91 |
| Extension process memory, MB |   10 |          51 |        63–65 |
| Extension process memory, MB |  100 |       55–56 |        87–88 |
| Extension process memory, MB | 1000 |       55–57 |      100–108 |

Single starts ranged from 23 to 106 ms. Memory varies more than these three runs show:
an earlier run with 7 reloads per step instead of 5 read up to 61 MB without features
and 117 MB with all of them. With all features, starting takes longer and memory grows
with more tabs, but far less than in proportion to them.

### Budget

On the same PC, with up to 1000 tabs. Check before a release; a result over the budget
is run again before it counts.

| Measure                  | No features | All features |
| ------------------------ | ----------: | -----------: |
| Start, median            |       60 ms |       150 ms |
| Extension process memory |       80 MB |       150 MB |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the
[developer guide](docs/development.md).

## Privacy

See [PRIVACY.md](PRIVACY.md).

## License

[MIT](LICENSE). Owner: nvmchris. Not affiliated with or endorsed by Mozilla.
Firefox is a trademark of the Mozilla Foundation.
