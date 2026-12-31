// Run from the repository root after updating example.txt, the Wasm package or defaults.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { decodeScramble, expandPreview, omitted, unpack } from "../js/example.js";
import { analysisOptions, defaults } from "../js/series.js";
import {
  clear_analysis,
  get_session_count,
  init_analysis,
  initSync,
  report_info,
  report_session,
} from "../pkg/cstimer_analyzer_web.js";

initSync({ module: readFileSync("pkg/cstimer_analyzer_web_bg.wasm") });
const options = analysisOptions(defaults);
function report(bytes) {
  init_analysis(options, bytes, "zh-CN");
  try {
    return {
      info: JSON.parse(report_info()),
      groups: Array.from({ length: get_session_count() }, (_, i) => JSON.parse(report_session(i))),
    };
  } finally {
    clear_analysis();
  }
}

const original = readFileSync("example.txt");
const expected = report(original);
assert.ok(expected.groups.length);
assert.deepEqual(expected.info.errors, []);
const preview = JSON.parse(original);
const version = createHash("sha256")
  .update("example-v1")
  .update(options)
  .update(
    JSON.stringify(
      expected.groups.map((g) =>
        g.sections.filter((s) => s.rows).map((s) => s.rows.map((r) => r.i)),
      ),
    ),
  )
  .update(original)
  .digest("hex");
preview.sampleVersion = version;
const outputs = new Map();
for (const group of expected.groups) {
  const { id, sections, summary } = group;
  const solves = preview[`session${id}`];
  assert.equal(solves.length, summary.count);
  const visible = new Set(
    sections
      .filter((s) => s.kind === "pb" || s.kind === "notes")
      .flatMap((s) => s.rows.map((r) => r.i)),
  );
  const scrambles = solves.map((row) => row[1]);
  const dictionary = new Map();
  const rows = solves.map((solve, i) => {
    assert.notEqual(solve[1], omitted);
    if (visible.has(i + 1)) return null;
    const scramble = solve[1];
    solve[1] = omitted;
    return scramble
      .split(" ")
      .map((move) => {
        if (!dictionary.has(move)) dictionary.set(move, dictionary.size + 35);
        return String.fromCodePoint(dictionary.get(move));
      })
      .join("");
  });
  const shard = { version, id, moves: [...dictionary.keys()], rows };
  const packed = JSON.stringify({ ...shard, rows: rows.map((s) => s ?? " ").join("!") });
  const decoded = unpack(JSON.parse(packed));
  assert.deepEqual(decoded, shard);
  for (const [i, row] of rows.entries()) {
    if (row !== null)
      assert.equal(decodeScramble(decoded, version, id, rows.length, i + 1), scrambles[i]);
  }
  outputs.set(`${id}.json`, packed);
}
const compact = structuredClone(preview);
compact.deltaSeconds = true;
for (const [key, rows] of Object.entries(compact)) {
  if (!/^session\d+$/.test(key)) continue;
  let stamp = 0;
  const packed = [];
  for (const row of rows) {
    const time = row[3];
    assert.ok(Number.isSafeInteger(time));
    row[3] = time - stamp;
    stamp = time;
    // Most solves need only a duration and timestamp delta in the preview.
    if (
      row.length === 4 &&
      row[0].length === 2 &&
      row[0][0] === 0 &&
      row[1] === omitted &&
      row[2] === ""
    )
      packed.push(row[0][1], row[3]);
    else packed.push(row);
  }
  compact[key] = packed;
}
const light = JSON.stringify(compact);
const expanded = expandPreview(JSON.parse(light));
assert.deepEqual(expanded, preview);
assert.deepEqual(report(Buffer.from(JSON.stringify(expanded))), expected);
// Match the audit's body-only budget. Small resources may be served uncompressed.
function bytes(body) {
  const n = Buffer.byteLength(body);
  return n < 1024 ? n : gzipSync(body, { level: 5 }).length;
}
const files = [
  "index.html",
  "css/style.css",
  "assets/favicon.svg",
  ...["js", "pkg"].flatMap((dir) =>
    readdirSync(dir)
      // Markdown and legacy HTML, like js/export/, load only on demand.
      .filter((f) => f.endsWith(".js") && f !== "report.js")
      .map((f) => `${dir}/${f}`),
  ),
];
const size = (files) => files.reduce((n, file) => n + bytes(readFileSync(file)), 0);
const base = size(files);
const restored = size(
  files.filter((file) => file !== "js/analysis-worker.js" && !file.startsWith("pkg/")),
);
const wasm = bytes(readFileSync("pkg/cstimer_analyzer_web_bg.wasm"));
const cold = base + wasm + bytes(light);
const details = Array.from(outputs.values()).reduce((n, text) => n + bytes(text), 0);
console.log("Estimated response bodies in bytes (gzip 5, files below 1 KiB uncompressed)", {
  restored,
  wasm,
  original: bytes(original),
  preview: bytes(light),
  cold,
  withAllScrambles: cold + details,
});
outputs.set("preview.json", light);
const check = process.argv.includes("--check");
if (!check) mkdirSync("assets/example", { recursive: true });
for (const [name, body] of outputs) {
  const path = `assets/example/${name}`;
  if (check)
    assert.ok(readFileSync(path, "utf8") === body, `Stale ${path}. Run node tools/example.mjs`);
  else writeFileSync(path, body);
}
