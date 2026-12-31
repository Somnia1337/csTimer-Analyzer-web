import { rolling } from "./stats.js";
// Report transformations have no DOM or storage dependencies.
// Version 2 retains undated solves and accepts near-integer milliseconds.
export const reportSchema = 2;
export const kinds = ["trend", "group", "pb", "recent"];
// A scope follows the displayed number, even when the csTimer storage key changes.
export const applies = (item, group) =>
  !item.scope || (item.scope.rank === group.rank && item.scope.name === group.name);
export const visible = (items, group) => items.filter((item) => applies(item, group));
export function retained(config, groups) {
  const next = { ...config };
  for (const kind of kinds)
    next[kind] = config[kind].filter((item) => !item.scope || groups.some((g) => applies(item, g)));
  return next;
}

function check(ok) {
  if (!ok) throw new Error("Inconsistent analysis report");
}
function legacyRange(label) {
  const [start, end] = label.split(" ~ ");
  return end?.includes("-") ? `${start},${end}` : start;
}
function validDate(value) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  );
}
function normalizeItem(kind, item) {
  const { key, interval } = item;
  check(typeof key === "string");
  if (kind === "recent") {
    if (!rolling(key) && !/^(?:[1-9]\d*|(?:[1-9]\d?|100)%)$/.test(key)) {
      const dates = key.split(",");
      check(dates.length <= 2 && dates.every(validDate) && dates[0] <= dates.at(-1));
    }
  } else {
    if (kind === "trend" && /^sr[1-9]\d*$/.test(key) && Number(key.slice(2)) <= 200) return item;
    check(/^(single|(?:mo|ao)[1-9]\d*)$/.test(key) && key !== "ao2");
    if (kind === "group")
      check(Number.isInteger(interval) && interval >= 0 && interval <= 4294967295);
    if (key === "ao1" || key === "mo1") return { ...item, key: "single" };
  }
  return item;
}
export const uid = (kind, item) =>
  `${kind}:${item.key}${kind === "group" ? `,${item.interval}` : ""}`;

export function normalizeSnapshot(data) {
  check(Array.isArray(data?.groups) && data.groups.length && Array.isArray(data.errors));
  const legacy = data.schema == null;
  check(legacy || data.schema === 1 || data.schema === reportSchema);
  const config = { ...data.config, dnf: data.config?.dnf ?? data.dnf };
  check(config.dnf === data.dnf);

  for (const kind of kinds) {
    if (!config[kind] && legacy) {
      config[kind] = data.groups[0].sections
        .filter((s) => s.kind === kind)
        .map((s, i) =>
          kind === "group"
            ? {
                key: s.key,
                interval: data.groups.some(
                  (g) => g.sections.filter((other) => other.kind === "group")[i]?.step !== s.step,
                )
                  ? 0
                  : s.step,
              }
            : { key: kind === "recent" ? legacyRange(s.key) : s.key },
        );
    }
    check(Array.isArray(config[kind]));
    config[kind] = config[kind].map((item) => {
      const normalized = normalizeItem(kind, item);
      if (normalized.scope != null)
        check(
          Number.isSafeInteger(normalized.scope.rank) &&
            normalized.scope.rank > 0 &&
            typeof normalized.scope.name === "string" &&
            data.groups.some((g) => applies(normalized, g)),
        );
      return normalized;
    });
  }
  const ids = new Set(),
    ranks = new Set();
  const groups = data.groups.map((group) => {
    if (!legacy) {
      check(Number.isInteger(group.id) && !ids.has(group.id));
      ids.add(group.id);
    }
    if (group.rank != null) {
      check(!ranks.has(group.rank));
      ranks.add(group.rank);
    }
    const n = group.summary.count;
    check(
      n > 0 &&
        typeof group.name === "string" &&
        Array.isArray(group.dates) &&
        group.dates.length === n &&
        group.dates.every(
          (stamp) => Number.isFinite(stamp) || (data.schema === reportSchema && stamp === null),
        ) &&
        (group.dnfs == null ||
          (Array.isArray(group.dnfs) &&
            group.dnfs.every(
              (v, i, list) => Number.isInteger(v) && v > (list[i - 1] ?? 0) && v <= n,
            ))) &&
        Array.isArray(group.sections),
    );
    const expected = new Map();
    for (const kind of kinds) {
      for (const item of visible(config[kind], group)) {
        const id = uid(kind, item);
        check(!expected.has(id));
        expected.set(id, item);
      }
    }
    const byId = new Map();
    const notes = [];
    const indices = { trend: 0, pb: 0, group: 0, recent: 0 };
    for (const s of group.sections) {
      if (s.kind === "notes") {
        check(Array.isArray(s.rows) && !notes.length);
        notes.push(s);
        continue;
      }
      check(kinds.includes(s.kind));
      const item = config[s.kind][indices[s.kind]++];
      const id = s.uid ?? (legacy && item ? uid(s.kind, item) : null);
      const wanted = expected.get(id);
      check(wanted && !byId.has(id) && uid(s.kind, wanted) === id);
      if (s.kind === "recent") {
        if (!s.uid) check(legacyRange(s.key) === wanted.key);
        check(s.summary === null || s.summary?.count > 0);
      } else {
        const scale = wanted.key === "single" ? 1 : Number(wanted.key.slice(2));
        check(s.key === wanted.key && s.scale === scale);
        if (s.kind === "trend" && !s.key.startsWith("sr"))
          check(Array.isArray(s.values) && s.values.length === n);
        if (s.kind === "pb")
          check(
            Array.isArray(s.rows) &&
              s.rows.every(
                (r, i, rows) =>
                  Number.isInteger(r.i) &&
                  r.i > (rows[i - 1]?.i ?? 0) &&
                  r.i <= n &&
                  Number.isFinite(r.value),
              ),
          );
        if (s.kind === "group")
          check(
            (s.interval ?? (legacy ? wanted.interval : null)) === wanted.interval &&
              s.step > 0 &&
              (!wanted.interval || s.step === wanted.interval) &&
              Array.isArray(s.bins),
          );
      }
      byId.set(
        id,
        s.uid ? s : { ...s, uid: id, ...(s.kind === "group" ? { interval: wanted.interval } : {}) },
      );
    }
    // Success curves are derived locally, even after a reload without the source file.
    if (group.singles) check(Array.isArray(group.singles) && group.singles.length === n);
    if (group.failed != null)
      check(
        Array.isArray(group.failed) &&
          group.failed.length === group.dnfs.length &&
          group.failed.every((v) => Number.isInteger(v) && v >= 0),
      );
    if (group.plus != null)
      check(
        Array.isArray(group.plus) &&
          group.plus.every((v, i, list) => Number.isInteger(v) && v > (list[i - 1] ?? 0) && v <= n),
      );
    for (const { key } of visible(config.trend, group)) {
      if (!key.startsWith("sr")) continue;
      check(group.singles || byId.has("trend:single"));
      const id = `trend:${key}`;
      byId.set(id, { kind: "trend", uid: id, key, scale: Number(key.slice(2)) });
    }
    // localCalendar computes relative periods from this session's timestamps.
    for (const { key } of visible(config.recent, group)) {
      const id = `recent:${key}`;
      if (rolling(key) && !byId.has(id))
        byId.set(id, { kind: "recent", uid: id, key, summary: null });
    }
    check(byId.size === expected.size);
    const normalized = { ...group };
    if (byId.has("trend:single")) delete normalized.singles;
    return {
      ...normalized,
      sections: [...Array.from(expected.keys(), (key) => byId.get(key)), ...notes],
    };
  });
  return { ...data, groups, config };
}

export function selectedIndex(items, selected) {
  const index = items.findIndex((s) => s.uid === selected);
  if (index >= 0) return index;
  return Math.max(
    0,
    items.findIndex(
      (s) => s.kind === "trend" && s.key === "ao100" && s.values.some((v) => v != null),
    ),
  );
}
export function withoutSeries(data, kind, index, selected, group = data.groups[0]) {
  const entries = data.config[kind];
  const item = entries[index];
  const removed = uid(kind, item);
  const remaining = entries.filter((_, i) => i !== index);
  const local = visible(remaining, group);
  const position = visible(entries, group).indexOf(item);
  const next = local[Math.min(position, local.length - 1)];
  const config = { ...data.config, [kind]: remaining };
  const parts = [];
  const groups = data.groups.map((g, i) => {
    if (!applies(item, g)) return g;
    const part = g.sections.find((s) => s.uid === removed);
    check(part);
    parts[i] = part;
    return {
      ...g,
      ...(removed === "trend:single" ? { singles: part.values } : {}),
      sections: g.sections.filter((s) => s !== part),
    };
  });
  return {
    data: { ...data, groups, config },
    undo: { kind, index, position, item, selected, parts },
    selected: selected === removed ? (next ? uid(kind, next) : null) : selected,
  };
}

export function beforeChange(data, change) {
  if (!change?.previous) return data;
  const { kind, previous } = change;
  return withoutSeries(data, kind, data.config[kind].indexOf(previous)).data;
}

export function restoreSeries(data, { kind, index, item, parts }) {
  const entries = data.config[kind].slice();
  entries.splice(index, 0, item);
  const groups = data.groups.map((g, i) =>
    parts[i] ? { ...g, sections: [...g.sections, parts[i]] } : g,
  );
  return normalizeSnapshot({ ...data, config: { ...data.config, [kind]: entries }, groups });
}

export function mergeDelta(base, delta, config, kind, item = config[kind].at(-1)) {
  const targets = base.groups.filter((g) => applies(item, g));
  check(
    base.sourceId === delta.sourceId &&
      base.dnf === delta.dnf &&
      targets.length > 0 &&
      targets.length === delta.groups.length,
  );
  const changes = new Map(delta.groups.map((g) => [g.id, g]));
  check(changes.size === targets.length);
  const groups = base.groups.map((g) => {
    if (!applies(item, g)) return g;
    const part = changes.get(g.id);
    check(
      part?.count === g.summary.count &&
        part.sections.length === 1 &&
        part.sections[0].uid === uid(kind, item),
    );
    return { ...g, sections: [...g.sections, ...part.sections] };
  });
  return normalizeSnapshot({ ...base, groups, config, time: delta.time });
}

export function sessionIndex(groups, previous) {
  return previous
    ? Math.max(
        0,
        groups.findIndex((g) =>
          previous.id == null
            ? g.name === previous.name && g.rank === previous.rank
            : g.id === previous.id,
        ),
      )
    : 0;
}

// Move just one item in the shared configuration. Other sessions' hidden ranges
// keep their relative order, including when a local item crosses shared items.
export function moveRange(data, group, from, to) {
  const recent = data.config.recent.slice();
  const items = visible(recent, group);
  check(items[from] && items[to]);
  const target = recent.indexOf(items[to]);
  recent.splice(recent.indexOf(items[from]), 1);
  recent.splice(target, 0, items[from]);
  return normalizeSnapshot({ ...data, config: { ...data.config, recent } });
}
