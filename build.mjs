import { cpSync } from "node:fs";
import { build } from "esbuild";

cpSync("static", "dist", { recursive: true });
await build({
  entryPoints: ["src/background.ts"],
  bundle: true,
  format: "esm",
  target: "firefox140",
  outdir: "dist",
});
