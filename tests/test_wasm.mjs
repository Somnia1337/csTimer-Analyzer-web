// Run after rebuilding pkg with: node --test tests/test_wasm.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  analysis_info,
  analyze_nth_session,
  clear_analysis,
  get_session_count,
  get_timings,
  init_analysis,
  initSync,
  render_markdown,
} from "../pkg/cstimer_analyzer_web.js";

const binary = new URL("../pkg/cstimer_analyzer_web_bg.wasm", import.meta.url);
initSync({ module: readFileSync(binary) });

function analyze(options, locale = "en") {
  const data = {
    properties: {
      sessionData: JSON.stringify({ 1: { rank: 1, name: "A *B* <i>text</i>" } }),
    },
    session1: [10000, 12000, 14000].map((ms) => [[-1, ms], "U", "*note*", 1704067200]),
  };
  // None of these cases should attempt to draw on the canvas.
  init_analysis(Buffer.from(options), Buffer.from(JSON.stringify(data)), {}, locale);
  try {
    const info = analysis_info();
    assert.equal(info, analysis_info());
    return { info, report: analyze_nth_session(0) };
  } finally {
    get_timings();
  }
}

test("invalid group options preserve line numbers and valid sections", () => {
  const { info, report } = analyze("\n# comment\ngroup(single)\ngroup(single, x)\nsummary");
  assert.match(info, /Line 3 .*two arguments/);
  assert.match(info, /Line 4 .*non-negative integer/);
  assert.match(report, /#### Summary/);
  assert.match(analyze("group(mo3)\nsummary", "zh-CN").info, /第 1 行.*两个参数/);
});

test("empty groups and DNF records do not suppress comments", () => {
  const { report } = analyze("group(mo3, 0)\ncommented");
  assert.match(report, /No valid scores/);
  const html = render_markdown(report);
  assert.ok(html.includes("A *B* &lt;i&gt;text&lt;/i&gt;"));
  assert.ok(html.includes("<strong>*note*</strong>"));
  assert.ok(html.includes("<details>"));
});

test("summary and recent agree on DNF-only means", () => {
  const { report } = analyze("dnfasok\nsummary\nrecent(3)");
  const html = render_markdown(report);
  assert.equal(html.match(/<code>12\.000<\/code>/g)?.length, 4);
  assert.equal(html.match(/<code>—<\/code>/g)?.length, 4);
  assert.doesNotMatch(report, /1193:|0\.000`/);
});

function start(options, rows, metadata = {}) {
  const file = {
    properties: { sessionData: JSON.stringify({ 1: { rank: 1, ...metadata } }) },
    session1: rows,
  };
  init_analysis(Buffer.from(options), Buffer.from(JSON.stringify(file)), {}, "en");
}

const pair = [
  [[0, 10000], "", "", 1704067200],
  [[0, 12000], "", "", 1704153600],
];

test("invalid ao2, short sessions and a true DNF are distinct", () => {
  start("trend(ao2)\nsummary\ntrend(mo3)", pair);
  assert.match(analysis_info(), /ao2 leaves no scores/);
  const report = analyze_nth_session(0);
  assert.match(report, /11\.000.*—/);
  assert.match(report, /Records not enough/);
  clear_analysis();
  start("trend(mo3)\nsummary", [
    ...pair,
    [[-1, 10], "", "", 1704067200],
    [[-1, 10], "", "", 1704067200],
  ]);
  assert.match(analyze_nth_session(0), /No valid scores[\s\S]*11\.000.*DNF/);
  clear_analysis();
});

test("historical dates use each instant's offset and recover inverted dates", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const rows = ["2024-07-01T04:30Z", "2024-01-01T04:30Z"].map((s) => [
      [0, 10000],
      "U",
      "note",
      Date.parse(s) / 1000,
    ]);
    start("commented\nrecent(2024-07-01)\nrecent(2023-12-31,2023-12-31)", rows, { date: [50, 20] });
    assert.match(analysis_info(), /invalid dates/);
    const report = analyze_nth_session(0);
    assert.match(report, /2023-12-31 ~ 2024-07-01/);
    assert.match(report, /@2024-07-01 00:30:00/);
    assert.match(report, /@2023-12-31 23:30:00/);
    assert.equal(report.match(/1. record within this range/g)?.length, 2);
    assert.doesNotMatch(report, /NaN|Infinity/);
  } finally {
    clear_analysis();
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("malformed files are diagnosed, partial imports keep valid data", () => {
  for (const [raw, message] of [
    ["{", /Invalid JSON/],
    ["[]", /csTimer export/],
  ]) {
    init_analysis(Buffer.from("summary"), Buffer.from(raw), {}, "en");
    assert.equal(get_session_count(), 0);
    assert.match(analysis_info(), message);
    clear_analysis();
  }
  init_analysis(
    Buffer.from("summary"),
    Buffer.from(
      JSON.stringify({
        session1: [...pair, null, [[0, 4294967296], "", "", 1], [[0, 1], "", "", 9e15]],
      }),
    ),
    {},
    "en",
  );
  assert.equal(get_session_count(), 1);
  const info = analysis_info();
  assert.match(info, /missing or invalid metadata/);
  assert.match(info, /position 3.*Invalid record/);
  assert.match(info, /position 4.*Invalid time/);
  assert.match(info, /position 5.*Invalid timestamp/);
  assert.match(analyze_nth_session(0), /11\.000/);
  clear_analysis();
});

test("analysis state is isolated and controlled independently of report text", () => {
  start("dnfasok", pair);
  assert.equal(get_session_count(), 0);
  assert.throws(() => analyze_nth_session(0));
  clear_analysis();
  start("summary\ndnfasok", pair, { name: "Analysis aborted" });
  assert.throws(() => start("commented", pair), /already running/);
  assert.equal(get_session_count(), 1);
  assert.match(analyze_nth_session(0), /11\.000/);
  assert.equal(analysis_info(), analysis_info());
  assert.match(analysis_info(), /Treat DNF/);
  get_timings();
  assert.equal(get_session_count(), 0);
  clear_analysis();
  assert.throws(() => analysis_info());
});
