// Run after rebuilding pkg with: node --test tests/test_wasm.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clear_analysis,
  get_session_count,
  init_analysis,
  initSync,
  render_markdown,
  report_info,
  report_session,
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
  init_analysis(options, Buffer.from(JSON.stringify(data)), locale);
  try {
    const info = report_info();
    assert.equal(info, report_info());
    return { info: JSON.parse(info), report: JSON.parse(report_session(0)) };
  } finally {
    clear_analysis();
  }
}

test("invalid group options preserve line numbers and valid sections", () => {
  const { info, report } = analyze("\n# comment\ngroup(single)\ngroup(single, x)\nsummary");
  assert.match(info.errors.join("\n"), /Line 3 .*two arguments/);
  assert.match(info.errors.join("\n"), /Line 4 .*non-negative integer/);
  assert.equal(info.show, true);
  assert.equal(report.summary.count, 3);
  assert.match(analyze("group(mo3)\nsummary", "zh-CN").info.errors.join("\n"), /第 1 行.*两个参数/);
});

test("empty groups and DNF records do not suppress comments", () => {
  const { report } = analyze("group(mo3, 0)\ncommented");
  assert.deepEqual(report.sections[0].bins, []);
  assert.equal(report.name, "A *B* <i>text</i>");
  assert.equal(report.sections[1].rows.length, 3);
  assert.ok(
    report.sections[1].rows.every(
      (row) => row.msg === "*note*" && row.state === "DNF" && !("value" in row),
    ),
  );
});

test("summary and recent agree on DNF-only means", () => {
  const { report } = analyze("dnfasok\nsummary\nrecent(3)");
  assert.deepEqual(report.summary, report.sections[0].summary);
  assert.deepEqual(report.summary, {
    best: null,
    worst: null,
    mean: 12000,
    avg: 12000,
    dnf: 3,
    count: 3,
    plus: 0,
    ok: 0,
  });
});

test("documentation still supports Markdown tables", () => {
  assert.match(render_markdown("|A|B|\n|-|-|\n|1|2|"), /<table>/);
});

function start(options, rows, metadata = {}) {
  const file = {
    properties: { sessionData: JSON.stringify({ 1: { rank: 1, ...metadata } }) },
    session1: rows,
  };
  init_analysis(options, Buffer.from(JSON.stringify(file)), "en");
}

const pair = [
  [[0, 10000], "", "", 1704067200],
  [[0, 12000], "", "", 1704153600],
];

test("invalid ao2, short sessions and a true DNF are distinct", () => {
  start("trend(ao2)\nsummary\ntrend(mo3)", pair);
  assert.match(report_info(), /ao2 leaves no scores/);
  const report = JSON.parse(report_session(0));
  assert.equal(report.summary.mean, 11000);
  assert.equal(report.summary.avg, null);
  assert.equal(report.sections[0].scale, 3);
  assert.deepEqual(report.sections[0].values, [null, null]);
  clear_analysis();
  start("trend(mo3)\nsummary", [
    ...pair,
    [[-1, 10], "", "", 1704067200],
    [[-1, 10], "", "", 1704067200],
  ]);
  const dnf = JSON.parse(report_session(0));
  assert.equal(dnf.summary.mean, 11000);
  assert.equal(dnf.summary.avg, null);
  assert.deepEqual(dnf.sections[0].values, [null, null, null, null]);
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
    assert.match(report_info(), /invalid dates/);
    const report = JSON.parse(report_session(0));
    assert.equal(report.from, rows[1][3]);
    assert.equal(report.to, rows[0][3]);
    assert.deepEqual(
      report.sections[0].rows.map((row) => row.at),
      rows.map((row) => row[3]),
    );
    assert.deepEqual(
      report.sections.slice(1).map((s) => s.summary.count),
      [1, 1],
    );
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
    init_analysis("summary", Buffer.from(raw), "en");
    assert.equal(get_session_count(), 0);
    assert.match(report_info(), message);
    clear_analysis();
  }
  init_analysis(
    "summary",
    Buffer.from(
      JSON.stringify({
        session1: [...pair, null, [[0, 4294967296], "", "", 1], [[0, 1], "", "", 9e15]],
      }),
    ),
    "en",
  );
  assert.equal(get_session_count(), 1);
  const info = JSON.parse(report_info()).errors.join("\n");
  assert.match(info, /missing or invalid metadata/);
  assert.match(info, /position 3.*Invalid record/);
  assert.match(info, /position 4.*Invalid time/);
  assert.match(info, /position 5.*Invalid timestamp/);
  assert.equal(JSON.parse(report_session(0)).summary.mean, 11000);
  clear_analysis();
});

test("analysis state is isolated and controlled independently of report text", () => {
  start("dnfasok", pair);
  assert.equal(get_session_count(), 0);
  assert.throws(() => JSON.parse(report_session(0)));
  clear_analysis();
  start("summary\ndnfasok", pair, { name: "Analysis aborted" });
  assert.throws(() => start("commented", pair), /already running/);
  assert.equal(get_session_count(), 1);
  assert.equal(JSON.parse(report_session(0)).summary.mean, 11000);
  assert.equal(report_info(), report_info());
  assert.match(report_info(), /Treat DNF/);
  clear_analysis();
  assert.equal(get_session_count(), 0);
  clear_analysis();
  assert.throws(() => report_info());
});

test("interactive sections share solve numbers and preserve gaps, zero times and diagnostics", () => {
  start(
    "summary\ntrend(single)\npbs(single)\ngroup(single,500)\nrecent(2)\ncommented\ninvalid",
    [...pair, [[-1, 9000], "L", "<note>", 1704240000], [[0, 0], "U", "", 1704326400]],
    { name: "<session>" },
  );
  try {
    const info = JSON.parse(report_info());
    assert.equal(info.applied.length, 6);
    assert.equal(info.show, true);
    assert.equal(info.dnf, false);
    assert.match(info.errors.join(" "), /Line 7/);
    const group = JSON.parse(report_session(0));
    assert.equal(group.name, "<session>");
    assert.equal(group.summary.best, 0);
    const [trend, pb, hist, recent, notes] = group.sections;
    assert.deepEqual(trend.values, [10000, 12000, null, 0]);
    assert.deepEqual(
      pb.rows.map((r) => [r.i, r.value]),
      [
        [1, 10000],
        [4, 0],
      ],
    );
    assert.deepEqual(hist.bins, [
      [0, 1],
      [10000, 1],
      [12000, 1],
    ]);
    assert.equal(recent.summary.count, 2);
    assert.equal(notes.rows[0].i, 3);
    assert.equal(notes.rows[0].msg, "<note>");
    assert.equal(notes.rows[0].at, group.dates[2]);
    assert.throws(() => report_session(1), /Invalid session index/);
  } finally {
    clear_analysis();
  }
  assert.throws(() => report_info(), /State not found/);
});

test("recent percentages include 100% and open dates use Latest", () => {
  for (const [lang, label] of [
    ["en", "Latest"],
    ["zh-CN", "最新"],
  ]) {
    const { report, info } = analyze("summary\nrecent(1%)\nrecent(100%)\nrecent(2023-12-01)", lang);
    assert.equal(report.sections[0].summary.count, 1);
    assert.deepEqual(report.sections[1].summary, report.summary);
    assert.equal(report.sections[2].key, `2023-12-01 ~ ${label}`);
    assert.deepEqual(report.sections[2].summary, report.summary);
    assert.ok(!info.errors.some((line) => line.includes("100%")));
  }
});
