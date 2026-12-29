# Foxtra

A modular browser extension that improves everyday Firefox use: tabs, sessions,
privacy, reading, media, downloads and more. Every feature can be switched on or
off, and nothing leaves your browser.

> **Status:** early. Only the skeleton exists. See [PLAN.md](PLAN.md) and the
> [issues](https://github.com/nvmchris/foxtra/issues).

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
```

`FIREFOX_BIN=/path/to/firefox` picks another Firefox for `test:e2e`. CI runs it on the
oldest supported ESR (140), the current ESR, release and beta; a failing beta does not
block.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Owner: nvmchris. Not affiliated with or endorsed by Mozilla.
Firefox is a trademark of the Mozilla Foundation.
