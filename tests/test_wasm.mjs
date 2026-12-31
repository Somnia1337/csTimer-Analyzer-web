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
  report_delta,
  report_extra,
  report_info,
  report_session,
  window_scrambles,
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
    return {
      info: JSON.parse(info),
      report: JSON.parse(report_session(0)),
      delta: JSON.parse(report_delta(0)),
    };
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
    assert.deepEqual(JSON.parse(report_info()).errors, [{ code: "date", id: 1 }]);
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
  const info = JSON.parse(report_info()).errors;
  assert.ok(info.some((e) => e.code === "rank" && e.id === 1));
  for (const [i, code] of ["error.shape", "error.time", "error.epoch"].entries())
    assert.deepEqual(
      info.find((e) => e.code === code),
      { id: 1, code, first: i + 3, count: 1 },
    );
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
    assert.ok(!info.errors.some((line) => typeof line === "string" && line.includes("100%")));
  }
});

test("partial reports keep stable keys and agree with full reports", () => {
  const options =
    "dnfasok\ntrend(mo3)\ngroup(single,0)\ngroup(single,500)\npbs(ao3)\nrecent(2024-01-01)";
  const { report, delta } = analyze(options);
  assert.deepEqual(delta, { id: report.id, count: 3, sections: report.sections });
  assert.deepEqual(report.dnfs, [1, 2, 3]);
  const keys = ["trend:mo3", "group:single,0", "group:single,500", "pb:ao3", "recent:2024-01-01"];
  for (const locale of ["en", "zh-CN"])
    assert.deepEqual(
      analyze(options, locale).delta.sections.map((s) => s.uid),
      keys,
    );
  assert.deepEqual(analyze("dnfasok\ntrend(mo3)").delta.sections, [report.sections[0]]);
});

test("PB window lookup skips malformed solves and preserves raw DNF timings", () => {
  const data = Buffer.from(
    JSON.stringify({
      session1: [
        null,
        [[0, 0], "U", "", 1704067200],
        [[2000, 5000], "R", "", 1704067201],
        [[-1, 3000], "F", "", 1704067202],
      ],
    }),
  );
  init_analysis("pbs(ao3)", data, "en");
  try {
    const g = JSON.parse(report_session(0));
    assert.deepEqual(g.singles, [0, 7000, null]);
    assert.deepEqual(g.failed, [3000]);
    assert.deepEqual(g.plus, [2]);
    assert.deepEqual(JSON.parse(window_scrambles(data, g.id, 3, 2)), ["R", "F"]);
    assert.throws(() => window_scrambles(data, g.id, 2, 3));
  } finally {
    clear_analysis();
  }
});

test("reserve ranks for usable sessions in numeric ID order before filling gaps", () => {
  const meta = { 1: {}, 2: { rank: 1 }, 3: { rank: 2 }, 4: { rank: 3 }, 10: { rank: 1 } };
  const entries = Object.keys(meta).map((id) => [
    `session${id}`,
    id === "3" ? [] : id === "4" ? [null] : pair,
  ]);
  for (const order of [entries, entries.slice().reverse()]) {
    const data = {
      ...Object.fromEntries(order),
      properties: { sessionData: JSON.stringify(meta) },
    };
    init_analysis("summary", Buffer.from(JSON.stringify(data)), "en");
    try {
      const groups = Array.from({ length: get_session_count() }, (_, i) =>
        JSON.parse(report_session(i)),
      );
      assert.deepEqual(
        groups.map((g) => [g.id, g.rank]),
        [
          [2, 1],
          [1, 2],
          [10, 3],
        ],
      );
      assert.deepEqual(
        JSON.parse(report_info())
          .errors.filter((e) => e.code === "rank")
          .map((e) => e.id),
        [1, 10],
      );
    } finally {
      clear_analysis();
    }
  }
});

test("calendar refresh matches Rust across DST with penalties, DNFs and trimmed averages", async () => {
  const { localCalendar } = await import("../js/stats.js");
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const rows = Array.from({ length: 45 }, (_, i) => [
      [i % 14 === 0 ? -1 : i % 3 === 0 ? 2000 : 0, 10000 + i],
      "",
      "",
      Date.parse("2025-03-09T04:00Z") / 1000 + i * 3600,
    ]);
    for (const dnf of [false, true]) {
      start(
        (dnf ? "dnfasok\n" : "") +
          "recent(2025-03-08,2025-03-08)\nrecent(2025-03-09,2025-03-09)\nrecent(2025-03-09)\nrecent(2025-03-15)\nrecent(1)",
        rows,
      );
      const group = JSON.parse(report_session(0));
      clear_analysis();
      const expected = structuredClone(group);
      group.days = 0;
      for (const section of group.sections.slice(0, -1)) section.summary = null;
      localCalendar({ dnf, groups: [group] });
      assert.equal(group.days, expected.days);
      assert.equal(group.sections[1].summary.count, 23);
      assert.deepEqual(
        group.sections.map((s) => s.summary),
        expected.sections.map((s) => s.summary),
      );
    }
  } finally {
    clear_analysis();
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("quartiles use exact valid scores, independent of bin size and displayed trends", () => {
  const rows = [10000, 10100, 10200, 10300, 10400, 10500].map((ms, i) => [
    [i === 5 ? 2000 : 0, ms],
    "",
    "",
    1704067200 + i,
  ]);
  start("group(single,0)\ngroup(single,10000)\ngroup(mo3,500)\ngroup(ao3,500)", rows);
  try {
    const groups = JSON.parse(report_delta(0)).sections;
    assert.deepEqual(
      groups.map((g) => g.quartiles),
      [
        [10100, 10250, 10400],
        [10100, 10250, 10400],
        [10150, 10250, 10684],
        [10150, 10250, 10350],
      ],
    );
  } finally {
    clear_analysis();
  }
  for (const [scores, expected] of [
    [[0], [0, 0, 0]],
    [
      [0, 0, 1, 1],
      [0, 1, 1],
    ],
    [
      [4294967295, 4294967295],
      [4294967295, 4294967295, 4294967295],
    ],
    [[], null],
  ]) {
    start("dnfasok\ngroup(single,500)", [
      ...scores.map((v) => [[0, v], "", "", 1]),
      [[-1, 1000], "", "", 2],
    ]);
    try {
      assert.deepEqual(JSON.parse(report_session(0)).sections[0].quartiles, expected);
    } finally {
      clear_analysis();
    }
  }
});

test("older distribution-only reports recover quartiles offline with both DNF policies", async () => {
  const { legacyQuartiles } = await import("../js/stats.js");
  const rows = Array.from({ length: 60 }, (_, i) => [
    [i % 9 === 0 ? -1 : 0, 10000 + ((i * 31) % 71)],
    "",
    "",
    1,
  ]);
  for (const dnf of [false, true]) {
    start(`${dnf ? "dnfasok\n" : ""}group(single,500)\ngroup(mo5,500)\ngroup(ao12,500)`, rows);
    try {
      const group = JSON.parse(report_session(0));
      for (const s of group.sections) {
        const expected = s.quartiles;
        delete s.quartiles;
        assert.deepEqual(legacyQuartiles(group, s, dnf), expected);
      }
    } finally {
      clear_analysis();
    }
  }
});

test("per-session extra calculations use the active DNF rule without changing the base report", () => {
  const data = {
    session1: [
      [[0, 10000], "", "", 1],
      [[-1, 20000], "", "", 2],
      [[2000, 7000], "", "", 3],
    ],
    session2: pair,
  };
  for (const dnf of [false, true]) {
    init_analysis(dnf ? "dnfasok\nsummary" : "summary", Buffer.from(JSON.stringify(data)), "en");
    try {
      const before = [report_info(), report_session(0), report_session(1)];
      const local = JSON.parse(report_extra(0, "trend(mo3)\ngroup(single,500)\nrecent(2)"));
      const [trend, hist, recent] = local.sections;
      assert.deepEqual(trend.values, [null, null, dnf ? 13000 : null]);
      assert.deepEqual(hist.bins, [
        [9000, 1],
        [10000, 1],
      ]);
      assert.equal(recent.summary.mean, dnf ? 14500 : 9000);
      assert.equal(recent.summary.plus, 1);
      assert.equal(recent.summary.dnf, 1);
      assert.equal(local.id, 1);
      assert.equal(local.count, 3);
      assert.throws(() => report_extra(2, "trend(single)"), /Invalid session index/);
      assert.deepEqual([report_info(), report_session(0), report_session(1)], before);
    } finally {
      clear_analysis();
    }
  }
});

test("session aliases use one recoverable source for summaries and PB windows", () => {
  const row = (ms, moves) => [[0, ms], moves, "", 1704067200];
  const canonical = [row(12345, "U")],
    alias = [row(9000, "D"), row(8000, "R")];
  const second = [row(15000, "B")];
  for (const input of [
    { session1: canonical, session01: alias, session2: second },
    { session2: second, session01: alias, session1: canonical },
    { session01: alias, session2: second },
    { session1: [null], session01: alias, session2: second },
    { session1: [], session01: alias, session2: second },
  ]) {
    const bytes = Buffer.from(JSON.stringify(input));
    const keep = input.session1 === canonical;
    init_analysis("summary\npbs(single)", bytes, "en");
    try {
      assert.equal(get_session_count(), 2);
      const first = JSON.parse(report_session(0));
      assert.equal(first.id, 1);
      assert.equal(first.summary.best, keep ? 12345 : 8000);
      assert.equal(JSON.parse(report_session(1)).summary.best, 15000);
      const conflicts = JSON.parse(report_info()).errors.filter((e) => e.code === "alias");
      assert.deepEqual(
        conflicts,
        keep ? [{ code: "alias", key: "session01", kept: "session1", count: 2 }] : [],
      );
      const moves = JSON.parse(
        window_scrambles(bytes, 1, first.summary.count, first.summary.count),
      );
      assert.deepEqual(moves, keep ? ["U"] : ["D", "R"]);
      assert.deepEqual(
        first.sections[0].rows.map((r) => r.scr),
        moves,
      );
    } finally {
      clear_analysis();
    }
  }
});

test("wide metadata does not extend the span or reorder interleaved solves", () => {
  start("summary", [...pair, ...pair], { date: [1672531200, 1735603200] });
  assert.deepEqual(JSON.parse(report_info()).errors, []);
  const g = JSON.parse(report_session(0));
  assert.deepEqual([g.from, g.to, g.days], [pair[0][3], pair[1][3], 2]);
  assert.deepEqual(
    g.dates,
    [...pair, ...pair].map((r) => r[3]),
  );
  clear_analysis();
});

test("rolling 30-day summaries match explicit Rust ranges across leap day in reverse order", async () => {
  const { localCalendar, adjacent, isoDay } = await import("../js/stats.js");
  const rows = Array.from({ length: 61 }, (_, i) => [
    [i % 14 === 0 ? -1 : i % 3 === 0 ? 2000 : 0, 10000 + i],
    "",
    "",
    new Date(2024, 0, i + 1, 12).getTime() / 1000,
  ]).reverse();
  for (const dnf of [false, true]) {
    try {
      start(
        `${dnf ? "dnfasok\n" : ""}recent(2024-02-01,2024-03-01)\nrecent(2024-01-02,2024-01-31)`,
        rows,
      );
      const group = JSON.parse(report_session(0));
      const [feb, jan] = group.sections.map((s) => s.summary);
      const range = { kind: "recent", uid: "recent:last-30" };
      group.sections = [range];
      localCalendar({ dnf, groups: [group] });
      assert.deepEqual(range.summary, feb);
      const { current, previous } = adjacent(group, "last-30", dnf);
      assert.deepEqual([previous.from, previous.to, current.from, current.to].map(isoDay), [
        "2024-01-02",
        "2024-01-31",
        "2024-02-01",
        "2024-03-01",
      ]);
      assert.deepEqual(
        [previous.total, previous.mean, current.total, current.mean],
        [30, jan.mean, 30, feb.mean],
      );
    } finally {
      clear_analysis();
    }
  }
});

test("numeric names survive reordering and csTimer endpoint dates need no repair", () => {
  for (const times of [
    [3, 1, 2],
    [1, 3, 2],
    [3, 2, 1],
  ]) {
    start(
      "summary",
      times.map((t) => [[0, 1000], "", "", t]),
      { name: 7, rank: 2, date: [times[0], times[2]] },
    );
    try {
      const g = JSON.parse(report_session(0));
      assert.deepEqual([g.name, g.rank, g.from, g.to, g.dates], ["7", 2, 1, 3, times]);
      assert.deepEqual(JSON.parse(report_info()).errors, []);
    } finally {
      clear_analysis();
    }
  }
});

test("CubeDesk millisecond noise is tolerated without accepting fractions or overflow", () => {
  const rows = [
    [0, 8.001 * 1000],
    [2000, 8001.000000000001],
    [0, -8.001 * 1000],
    [0, 0],
    [0, 9000],
    [0, 8001.25],
    [2000, 4294967295],
    [0, "1000"],
  ].map((time, i) => [time, "", "", i]);
  start("trend(single)\ntrend(ao5)", rows, { date: [0, 7] });
  try {
    const g = JSON.parse(report_session(0));
    assert.deepEqual(g.sections[0].values, [8001, 10001, null, 0, 9000]);
    assert.equal(g.sections[1].values[4], 9001);
    assert.deepEqual(g.failed, [8001]);
    assert.deepEqual(JSON.parse(report_info()).errors, [
      { code: "error.time", id: 1, first: 6, count: 3 },
    ]);
  } finally {
    clear_analysis();
  }
});

test("undated solves stay aligned across PB, comments, count and calendar reports", () => {
  const rows = [
    [[0, 10000], null, "memo", null],
    [[2000, 7000], "R", null, 0],
    [[0, 8000]],
    [[0, 7000], "U", "", 1704153600],
  ];
  start(
    "trend(single)\npbs(single)\ncommented\nrecent(4)\nrecent(100%)\nrecent(1969-01-01,2025-01-01)",
    rows,
  );
  try {
    const g = JSON.parse(report_session(0));
    assert.deepEqual(g.dates, [null, 0, null, 1704153600]);
    assert.deepEqual([g.from, g.to, g.days], [0, 1704153600, 2]);
    assert.deepEqual(g.sections[0].values, [10000, 9000, 8000, 7000]);
    assert.deepEqual(
      g.sections[1].rows.map((r) => r.at),
      g.dates,
    );
    assert.deepEqual(
      g.sections[2].rows.map((r) => [r.i, r.at, r.scr]),
      [[1, null, ""]],
    );
    assert.deepEqual(
      g.sections.slice(3).map((s) => s.summary.count),
      [4, 4, 2],
    );
    assert.deepEqual(JSON.parse(report_info()).errors, [{ code: "undated", id: 1, count: 2 }]);
    const bytes = Buffer.from(JSON.stringify({ session1: rows }));
    assert.deepEqual(JSON.parse(window_scrambles(bytes, 1, 4, 4)), ["", "R", "", "U"]);
  } finally {
    clear_analysis();
  }
});
