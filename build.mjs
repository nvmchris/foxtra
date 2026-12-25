import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const options = { bundle: true, target: "firefox140", outbase: "src", outdir: "dist" };
const contentScripts = existsSync("src/features")
  ? readdirSync("src/features")
      .filter((file) => file.endsWith(".content.ts"))
      .map((file) => `src/features/${file}`)
  : [];

cpSync("static", "dist", { recursive: true });

// package.json is the only place the version is written.
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const manifest = readJson("static/manifest.json");
if ("version" in manifest) {
  throw new Error("Remove version from static/manifest.json: it comes from package.json.");
}
const { version } = readJson("package.json");
// What Firefox accepts: one to four numbers, without leading zeros.
if (typeof version !== "string" || !/^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){0,3}$/.test(version)) {
  throw new Error(`Invalid version in package.json: ${version}`);
}
writeFileSync("dist/manifest.json", JSON.stringify({ ...manifest, version }, null, 2));

await build({ ...options, entryPoints: ["src/background.ts"], format: "esm" });
await build({
  ...options,
  // The build test runs this script without the pages.
  entryPoints: ["src/options/options.ts"].filter(existsSync),
  outbase: "src/options",
  format: "esm",
});
await build({
  ...options,
  entryPoints: ["src/popup/popup.ts"].filter(existsSync),
  format: "esm",
});
await build({
  ...options,
  entryPoints: ["src/sidebar/panel.ts"].filter(existsSync),
  entryNames: "sidebar/sidebar",
  format: "esm",
});
// The changelog text is bundled at build time: CHANGELOG.md stays the only source.
const changelogPage = ["src/options/changelog-page.ts"].filter(existsSync);
await build({
  ...options,
  entryPoints: changelogPage,
  outbase: "src/options",
  format: "esm",
  define: changelogPage.length
    ? { __CHANGELOG__: JSON.stringify(readFileSync("CHANGELOG.md", "utf8")) }
    : {},
});
// Content scripts are not modules.
await build({ ...options, entryPoints: contentScripts, format: "iife" });
