import assert from "node:assert/strict";
import test from "node:test";
import { points } from "../js/charts.js";
import {
  mergeDelta,
  moveRange,
  normalizeSnapshot,
  restoreSeries,
  retained,
  selectedIndex,
  sessionIndex,
  visible,
  withoutSeries,
} from "../js/state.js";
import { adjacent, pbWindow, success, windowMedian } from "../js/stats.js";

function fixture() {
  const trend = [{ key: "single" }, { key: "ao300" }];
  const group = [
    { key: "single", interval: 0 },
    { key: "single", interval: 500 },
  ];
  const sections = [
    ...trend.map(({ key }) => ({
      kind: "trend",
      uid: `trend:${key}`,
      key,
      scale: key === "single" ? 1 : 300,
      values: [null],
    })),
    ...group.map(({ key, interval }) => ({
      kind: "group",
      uid: `group:single,${interval}`,
      interval,
      key,
      scale: 1,
      step: 500,
      bins: [],
    })),
  ];
  return {
    schema: 1,
    sourceId: "test",
    dnf: false,
    errors: [],
    config: { dnf: false, trend, group, recent: [], pb: [] },
    groups: [{ id: 4, name: "x", dates: [123], summary: { count: 1 }, sections }],
  };
}

test("stable identities restore order, preserving old large windows and equal effective steps", () => {
  const data = fixture();
  data.groups[0].sections.reverse();
  assert.deepEqual(normalizeSnapshot(data), fixture());
  for (const alias of ["mo1", "ao1"]) {
    const legacy = fixture();
    delete legacy.schema;
    for (const s of legacy.groups[0].sections) delete s.uid;
    legacy.config.trend[0].key = alias;
    assert.deepEqual(normalizeSnapshot(legacy).config, fixture().config);
  }
});
test("reject missing, duplicate, mismatched, or malformed sections", () => {
  for (const change of [
    (g) => g.sections.pop(),
    (g) => (g.sections[1] = g.sections[0]),
    (g) => (g.sections[0].key = "ao300"),
    (g) => g.sections[0].values.pop(),
    (g) => g.dates.pop(),
    (g) => (g.sections[2].interval = 500),
  ]) {
    const data = fixture();
    change(data.groups[0]);
    assert.throws(() => normalizeSnapshot(data));
  }
  for (const key of ["ao2", "mo1", "ao1", "2025-02-29"]) {
    const data = fixture();
    const recent = key.includes("-");
    const kind = recent ? "recent" : "trend";
    data.config[kind].push({ key });
    data.groups[0].sections.push({
      kind,
      key,
      uid: `${kind}:${key}`,
      scale: 2,
      values: [null],
      summary: null,
    });
    assert.throws(() => normalizeSnapshot(data));
  }
});
test("remove before selection, remove last, clear, add again, reject unrelated deltas", () => {
  const data = fixture();
  const id = "trend:ao300";
  const first = withoutSeries(data, "trend", 0, id);
  assert.equal(first.selected, id);
  assert.equal(first.data.groups[0].sections[0].values, data.groups[0].sections[1].values);
  const last = withoutSeries(data, "trend", 1, id);
  assert.equal(last.selected, "trend:single");
  const empty = withoutSeries(last.data, "trend", 0, last.selected);
  assert.equal(empty.selected, null);
  const delta = {
    sourceId: data.sourceId,
    dnf: false,
    time: 12,
    groups: [{ id: 4, count: 1, sections: [data.groups[0].sections[0]] }],
  };
  assert.deepEqual(mergeDelta(empty.data, delta, last.data.config, "trend"), {
    ...last.data,
    time: 12,
  });
  for (const patch of [
    { sourceId: "other" },
    { dnf: true },
    { groups: [{ ...delta.groups[0], id: 2 }] },
    { groups: [{ ...delta.groups[0], count: 2 }] },
  ])
    assert.throws(() => mergeDelta(empty.data, { ...delta, ...patch }, last.data.config, "trend"));
  assert.deepEqual(data, fixture());
});
test("selection follows session id and falls back on short sessions", () => {
  assert.equal(sessionIndex([{ id: 5 }, { id: 4 }], { id: 4 }), 1);
  assert.equal(sessionIndex([{ id: 5 }], { id: 4 }), 0);
  const entries = [
    { uid: "trend:single" },
    { uid: "trend:ao100", kind: "trend", key: "ao100", values: [null] },
  ];
  assert.equal(selectedIndex(entries), 0);
  entries[1].values.push(0);
  assert.equal(selectedIndex(entries), 1);
  assert.equal(selectedIndex(entries, "trend:single"), 0);
});
test("drawing retains both extrema, gaps and isolated solves in one pixel", () => {
  const values = [4, 3, 9, 0, 2, 5, null, 6, null, 3, 4];
  assert.deepEqual([...points(values, 0, 10, () => 0)], [0, 2, 3, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual([...points(values, 7, 10, (i) => i)], [7, 8, 9, 10, 11]);
});

function group(singles, dates = singles.map(() => 1704067200)) {
  return {
    sections: [],
    singles,
    dates,
    dnfs: singles.flatMap((v, i) => (v == null ? [i + 1] : [])),
  };
}
test("adjacent windows split once, share dates but never solves", () => {
  assert.deepEqual(adjacent(group(Array(5).fill(0)), "50%"), { missing: 1 });
  assert.deepEqual(adjacent(group(Array(399).fill(0)), "200"), { missing: 1 });
  for (const [n, key, span] of [
    [6, "50%", 3],
    [400, "200", 200],
    [51, "10%", 6],
  ]) {
    const data = group(Array(n).fill(0));
    const { previous, current } = adjacent(data, key);
    assert.equal(previous.total, span);
    assert.equal(current.total, span);
    assert.equal(previous.last + 1, current.first);
    assert.equal(current.last, n);
    assert.equal(previous.days, 1);
    assert.equal(previous.mean, 0);
    assert.equal(current.p90, 0);
    for (const ratio of ["51%", "60%", "100%"])
      assert.deepEqual(adjacent(data, ratio), { overlap: true });
  }
});
test("adjacent calendar dates use civil days on both sides of DST", () => {
  const old = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const end of ["2025-03-10", "2025-11-03"]) {
      const stamps = Array.from({ length: 4 }, (_, i) => {
        const d = new Date(`${end}T00:05:00`);
        d.setDate(d.getDate() - 3 + i);
        return d.getTime() / 1000;
      });
      const start = new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
      const g = group([1000, 2000, 3000, 4000], stamps);
      for (const key of [start, `${start},${end}`]) {
        const result = adjacent(g, key);
        assert.equal(result.previous.mean, 1500);
        assert.equal(result.current.mean, 3500);
        assert.equal(result.current.days, 2);
      }
      assert.equal(adjacent(g, end).previous.total, 1);
      assert.equal(adjacent(g, "2023-01-01,2023-01-02").previous, null);
    }
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});
test("DNF timing changes only the mean, not success, Sub 15 or percentiles", () => {
  const g = { ...group([null, null, null, 14999, 15000, null]), failed: [10, 11, 12, 1] };
  const a = adjacent(g, "3", false),
    b = adjacent(g, "3", true);
  assert.equal(a.previous.median, null);
  assert.equal(a.previous.mean, null);
  assert.equal(b.previous.mean, 11);
  assert.equal(a.current.mean, 15000);
  assert.equal(b.current.mean, 10000);
  assert.equal(a.current.sub, 1);
  assert.deepEqual({ ...a.current, mean: 10000 }, b.current);
  assert.deepEqual(success(g.singles, 3), [null, null, 0, 100 / 3, 200 / 3, 200 / 3]);
  assert.equal(windowMedian([4294967294, 4294967295], 2, 2), 4294967295);
});
test("PB tails use solve order for ties, count +2 once and sort DNF last unless enabled", () => {
  const g = { ...group([5000, 5000, 10000, 10000, null]), failed: [1000], plus: [2] };
  const stat = { key: "ao5", scale: 5 };
  const rows = pbWindow(g, 5, stat, false);
  assert.equal(rows[0].trim, -1);
  assert.equal(rows[4].trim, 1);
  assert.equal(rows[1].plus, true);
  assert.equal(rows[1].time, 5000);
  const counted = pbWindow(g, 5, stat, true);
  assert.equal(counted[4].trim, -1);
  assert.equal(counted[3].trim, 1);
  assert.ok(pbWindow(g, 5, { key: "mo5", scale: 5 }, true).every((r) => !r.trim));
});

test("same session-only key in two sessions stays independent on removal, undo and reimport", () => {
  const data = fixture();
  const [g] = data.groups;
  g.rank = 3;
  data.groups.push({ ...g, id: 11, rank: 8 });
  for (const { rank, name } of data.groups)
    data.config.trend.push({ key: "sr5", scope: { rank, name } });
  const normalized = normalizeSnapshot(data);
  const { data: removed, undo } = withoutSeries(
    normalized,
    "trend",
    3,
    "trend:sr5",
    normalized.groups[1],
  );
  assert.equal(undo.position, 2);
  assert.equal(visible(removed.config.trend, g).length, 3);
  assert.equal(visible(removed.config.trend, data.groups[1]).length, 2);
  assert.deepEqual(restoreSeries(removed, undo), normalized);
  const next = retained(data.config, [
    { rank: 5, name: g.name },
    { rank: 8, name: "renamed" },
  ]);
  assert.equal(next.trend.length, 2);
  assert.equal(data.config.trend.length, 4);
  assert.throws(() => normalizeSnapshot({ ...data, groups: [g] }));
  data.config.trend.push({ key: "sr5" });
  assert.throws(() => normalizeSnapshot(data));
});

test("Web uses the same time boundaries as Rust", async () => {
  const { readFileSync } = await import("node:fs");
  const { fmt } = await import("../js/ui-manager.js");
  for (const [ms, text] of JSON.parse(readFileSync(new URL("./time.json", import.meta.url))))
    assert.equal(fmt(ms), text);
});

test("older reports keep text diagnostics and never present stale date totals", async () => {
  const { diagnostic } = await import("../js/locale.js");
  const { localCalendar } = await import("../js/stats.js");
  assert.equal(diagnostic("Original warning"), "Original warning");
  const range = { kind: "recent", uid: "recent:2020-01-01", summary: { count: 123 } };
  const group = { dates: [1704067200], sections: [range], summary: { count: 1 } };
  localCalendar({ groups: [group] });
  assert.equal(group.days, 1);
  assert.equal(range.summary, null);
  assert.equal(range.incomplete, true);
});

test("quartile lines split painted bars in proportion to cumulative counts", async () => {
  const { cuts } = await import("../js/charts.js");
  assert.deepEqual(
    cuts([1, 0, 6, 1], 8).map((m) => [m.i, m.fraction]),
    [
      [2, 1 / 6],
      [2, 0.5],
      [2, 5 / 6],
    ],
  );
  assert.deepEqual(
    cuts([1, 1, 2], 4).map((m) => [m.i, m.fraction]),
    [
      [0, 1],
      [1, 1],
      [2, 0.5],
    ],
  );
});

test("reordering across hidden ranges preserves each session's summaries and undo", () => {
  const data = fixture();
  const group = data.groups[0];
  group.rank = 1;
  data.groups.push({ ...group, id: 8, rank: 2 });
  data.config.recent = [
    { key: "10%" },
    { key: "5", scope: { rank: 2, name: "x" } },
    { key: "5", scope: { rank: 1, name: "x" } },
    { key: "200" },
  ];
  for (const g of data.groups) {
    g.sections = [
      ...g.sections,
      ...visible(data.config.recent, g).map(({ key }) => ({
        uid: `recent:${key}`,
        kind: "recent",
        key,
        summary: { count: 1, best: g.id * 1000 + Number.parseInt(key, 10) },
      })),
    ];
  }
  const original = structuredClone(data);
  const ordered = moveRange(data, group, 2, 0);
  const keys = (report) =>
    report.groups.map((g) =>
      g.sections.filter((s) => s.kind === "recent").map((s) => [s.key, s.summary.best]),
    );
  assert.deepEqual(keys(ordered), [
    [
      ["200", 4200],
      ["10%", 4010],
      ["5", 4005],
    ],
    [
      ["200", 8200],
      ["10%", 8010],
      ["5", 8005],
    ],
  ]);
  const local = moveRange(ordered, ordered.groups[0], 2, 0);
  assert.deepEqual(keys(local)[1], keys(ordered)[1]);
  assert.deepEqual(keys(local)[0][0], ["5", 4005]);
  const { data: removed, undo } = withoutSeries(local, "recent", 0, "recent:5", local.groups[0]);
  assert.equal(keys(removed)[0].length, 2);
  assert.deepEqual(restoreSeries(removed, undo), local);
  assert.deepEqual(data, original);
  assert.throws(() => moveRange(data, group, 0, 3));
});

test("restore corrects stale bounds even in the same timezone and preserves legacy nulls", async () => {
  const { localCalendar, solveReader } = await import("../js/stats.js");
  const data = group([12000, null, 14002], [300, 100, 200]);
  Object.assign(data, { from: 0, to: 500, dnfs: [], plus: [3] });
  localCalendar({ groups: [data], zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  assert.deepEqual([data.from, data.to, data.outOfOrder], [100, 300, true]);
  const read = solveReader(data);
  assert.equal(read(2).miss, true);
  assert.deepEqual(read(3), { number: 3, miss: false, time: 14002, plus: true });
});

test("rolling calendar windows follow the latest local day across DST, imports and restored zones", async () => {
  const { localCalendar } = await import("../js/stats.js");
  const prior = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const stamp = (s) => Date.parse(s) / 1000;
    const data = fixture();
    data.config.trend = [];
    data.config.group = [];
    data.config.recent = [{ key: "last-7" }, { key: "last-30" }];
    const g = data.groups[0];
    g.sections = [];
    g.dates = [
      "2025-03-10T03:30Z",
      "2025-03-03T05:00Z",
      "2025-03-03T04:59Z",
      "2025-02-24T06:00Z",
    ].map(stamp);
    g.summary.count = 4;
    g.singles = [13000, null, 11000, 10000];
    g.dnfs = [2];
    g.failed = [8000];
    g.plus = [1];
    data.zone = process.env.TZ;
    const report = localCalendar(normalizeSnapshot(data));
    const [week, month] = report.groups[0].sections;
    assert.equal(week.summary.count, 2);
    assert.equal(week.summary.plus, 1);
    assert.equal(week.summary.dnf, 1);
    assert.equal(month.summary.count, 4);
    const { previous, current } = adjacent(g, "last-7");
    assert.deepEqual([previous.total, current.total, current.days], [2, 2, 2]);
    process.env.TZ = "UTC";
    localCalendar(report);
    assert.equal(week.summary.count, 1);
    assert.equal(week.summary.mean, 13000);
    g.dates.push(stamp("2026-01-02T10:00Z"));
    g.singles.push(9000);
    g.summary.count++;
    const imported = localCalendar(normalizeSnapshot(data)).groups[0];
    assert.equal(imported.sections[0].summary.mean, 9000);
    assert.equal(imported.sections[1].summary.count, 1);
    data.config.recent = [{ key: "last-8" }];
    assert.throws(() => normalizeSnapshot(data));
  } finally {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  }
});

test("flat and cached example previews preserve penalties, zeroes and per-session timestamps", async () => {
  const { expandPreview, omitted } = await import("../js/example.js");
  const stamp = 1704110400;
  for (const flat of [false, true]) {
    const pair = (ms, delta) => (flat ? [ms, delta] : [[ms, delta]]);
    const sample = {
      deltaSeconds: true,
      session1: [
        ...pair(12000, stamp),
        ...pair(0, 0),
        [[-1, 13000], "U", "memo", -3],
        ...pair(15500, 8),
      ],
      session2: [[[2000, 10000], "R", "", stamp]],
      properties: { sessionData: "{}" },
    };
    const expected = {
      session1: [
        [[0, 12000], omitted, "", stamp],
        [[0, 0], omitted, "", stamp],
        [[-1, 13000], "U", "memo", stamp - 3],
        [[0, 15500], omitted, "", stamp + 5],
      ],
      session2: [[[2000, 10000], "R", "", stamp]],
      properties: { sessionData: "{}" },
    };
    assert.deepEqual(expandPreview(sample), expected);
    assert.deepEqual(expandPreview(sample), expected);
  }
});

test("calendar gaps never become epoch dates or displace solve numbers", async () => {
  const { localCalendar, dateBounds } = await import("../js/stats.js");
  const dates = [null, 86400, null, 0, null];
  const group = {
    dates,
    singles: [1, 2, 3, 4, 5],
    summary: { count: 5 },
    sections: [
      { kind: "recent", uid: "recent:last-7" },
      { kind: "recent", uid: "recent:1969-01-01" },
    ],
  };
  localCalendar({ groups: [group] });
  assert.deepEqual([group.from, group.to, group.days, group.outOfOrder], [0, 86400, 2, true]);
  assert.deepEqual(
    group.sections.map((s) => s.summary.count),
    [2, 2],
  );
  assert.equal(adjacent(group, "last-7", false).current.total, 2);
  assert.equal(adjacent(group, "1", false).current.days, 0);
  assert.equal(dateBounds(dates, 4).from, null);
  group.dates.fill(null);
  localCalendar({ groups: [group] });
  assert.deepEqual([group.from, group.to, group.days], [null, null, 0]);
  assert.ok(group.sections.every((s) => !s.summary && !s.period));
  assert.ok(!adjacent(group, "last-7", false).current);
});
