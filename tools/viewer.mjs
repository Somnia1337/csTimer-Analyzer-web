// Generate only the offline reader. The app fetches it when saving an HTML report.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const version = readFileSync("index.html", "utf8").match(/data-version="([\d.]+)"/)[1];
const output = "assets/viewer.js";
const result = await build({
  entryPoints: ["js/export/viewer.js"],
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  charset: "utf8",
  minify: true,
  legalComments: "none",
  banner: { js: `// csTimer viewer ${version}` },
  write: false,
  metafile: true,
});
const code = result.outputFiles[0].text;
assert.deepEqual(
  Object.values(result.metafile.outputs).flatMap((o) => o.imports),
  [],
);
assert.doesNotMatch(code, /<\/script/i);
if (process.argv.includes("--check")) {
  assert.ok(
    readFileSync(output, "utf8") === code,
    "Stale offline viewer. Run node tools/viewer.mjs",
  );
} else writeFileSync(output, code);
