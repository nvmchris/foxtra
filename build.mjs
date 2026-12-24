import { cpSync, existsSync, readdirSync } from "node:fs";
import { build } from "esbuild";

const options = { bundle: true, target: "firefox140", outbase: "src", outdir: "dist" };
const contentScripts = existsSync("src/features")
  ? readdirSync("src/features")
      .filter((file) => file.endsWith(".content.ts"))
      .map((file) => `src/features/${file}`)
  : [];

cpSync("static", "dist", { recursive: true });
await build({ ...options, entryPoints: ["src/background.ts"], format: "esm" });
// Content scripts are not modules.
await build({ ...options, entryPoints: contentScripts, format: "iife" });
