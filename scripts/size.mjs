// Prints the size of every built script as a Markdown table. A report only, without a limit.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const files = readdirSync("dist", { recursive: true })
  .filter((file) => file.endsWith(".js"))
  .sort();
if (!files.length) throw new Error("No scripts in dist: run `npm run build` first.");

const sizes = files.map((file) => {
  const content = readFileSync(`dist/${file}`);
  return [file, content.length, gzipSync(content).length];
});
const total = (column) => sizes.reduce((sum, row) => sum + row[column], 0);
const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

console.log("| Script | Raw | Gzip |\n| --- | ---: | ---: |");
for (const [file, raw, gzip] of [...sizes, ["Total", total(1), total(2)]]) {
  console.log(`| ${file} | ${kb(raw)} | ${kb(gzip)} |`);
}
