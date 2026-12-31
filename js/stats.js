// One aligned solve axis for comparisons, success rates and PB windows.
export const singles = (g) => g.sections.find((s) => s.uid === "trend:single")?.values ?? g.singles;

const ascending = (a, b) => a - b;
function median(sorted) {
  const n = sorted.length;
  return n ? Math.round((sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2) : null;
}
export function windowMedian(values, end, n) {
  return median(
    values
      .slice(end - n, end)
      .filter((v) => v != null)
      .sort(ascending),
  );
}

export function success(values, n) {
  let count = 0;
  return values.map((v, i) => {
    if (v != null) count++;
    if (values[i - n] != null) count--;
    return i + 1 < n ? null : (100 * count) / n;
  });
}

// Calendar ordinals, not elapsed 24-hour periods across DST transitions.
export function day(stamp) {
  if (stamp == null) return null;
  const d = new Date(stamp * 1000);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}
// Relative keys contain a dash like fixed dates, so date-free exports omit both.
export const rolling = (key) => key === "last-7" || key === "last-30";
export const isoDay = (d) => new Date(d * 86400000).toISOString().slice(0, 10);
function calendarRange(key, dates) {
  const [a, b] = key.split(",");
  const end = b
    ? Date.parse(b) / 86400000
    : dates.reduce((x, y) => (y == null ? x : Math.max(x, y)), -Infinity);
  const start = rolling(key) ? end - Number(key.slice(5)) + 1 : Date.parse(a) / 86400000;
  return [start, end];
}
export function adjacent(group, key, dnf) {
  const percent = key.endsWith("%") ? Number.parseInt(key, 10) : null;
  if (percent > 50) return { overlap: true };
  const values = singles(group);
  if (!values) return null;
  const length = values.length;
  const dates = key.includes("-") ? group.dates.map(day) : null;
  let split,
    end,
    size,
    byDate = key.includes("-");
  if (byDate) {
    [split, end] = calendarRange(key, dates);
    size = end - split + 1;
    if (!Number.isFinite(end) || size < 1) return {};
  } else {
    size = percent ? Math.ceil((length * percent) / 100) : Number(key);
    if (2 * size > length) return { missing: 2 * size - length };
    end = length - 1;
    split = length - size;
  }
  const failed = dnf ? new Map(group.dnfs?.map((i, j) => [i - 1, group.failed?.[j]])) : null;
  function segment(start, stop) {
    const days = new Set(),
      valid = [];
    let first,
      last,
      from = Infinity,
      to = -Infinity,
      sum = 0,
      total = 0;
    for (let i = byDate ? 0 : start; i < (byDate ? length : stop + 1); i++) {
      const at = byDate ? dates[i] : i;
      if (at == null || at < start || at > stop) continue;
      first ??= i + 1;
      last = i + 1;
      if (group.dates?.[i] != null) {
        const date = byDate ? at : day(group.dates[i]);
        days.add(date);
        from = Math.min(from, date);
        to = Math.max(to, date);
      }
      total++;
      if (values[i] != null) {
        valid.push(values[i]);
        sum += values[i];
      } else if (dnf) sum += failed.get(i);
    }
    if (!total) return null;
    valid.sort(ascending);
    const count = valid.length,
      den = dnf ? total : count;
    return {
      first,
      last,
      total,
      count,
      days: days.size,
      from: rolling(key) ? start : days.size ? from : null,
      to: rolling(key) ? stop : days.size ? to : null,
      mean: den && Number.isFinite(sum) ? Math.round(sum / den) : null,
      median: median(valid),
      p90: valid[Math.ceil(count * 0.9) - 1] ?? null,
      sub: valid.filter((v) => v < 15000).length,
    };
  }
  return { previous: segment(split - size, split - 1), current: segment(split, end) };
}

export function solveReader(group) {
  const values = singles(group);
  const failed = new Map(group.dnfs?.map((i, j) => [i, group.failed?.[j]]));
  const plus = new Set(group.plus);
  return (number) => {
    const miss = failed.has(number) || values?.[number - 1] === null;
    return {
      number,
      miss,
      plus: plus.has(number),
      time: miss ? failed.get(number) : values?.[number - 1],
    };
  };
}

export function pbWindow(group, end, stat, dnf) {
  const read = solveReader(group);
  const rows = Array.from({ length: stat.scale }, (_, i) => read(end - stat.scale + i + 1));
  // Match Rust's (is_dnf, milliseconds, index) order, including ties.
  if (stat.key.startsWith("ao") && rows.every((r) => r.time != null || (r.miss && !dnf))) {
    const sorted = rows
      .slice()
      .sort((a, b) => (!dnf && a.miss - b.miss) || a.time - b.time || a.number - b.number);
    const cut = Math.ceil(rows.length / 20);
    for (let i = 0; i < cut; i++) {
      sorted[i].trim = -1;
      sorted.at(-1 - i).trim = 1;
    }
  }
  return rows;
}

function mean(list) {
  return list.length ? Math.round(list.reduce((sum, v) => sum + v, 0) / list.length) : null;
}

export function dateBounds(dates, first = 0) {
  let from = null,
    to = null,
    outOfOrder = false;
  for (let i = first; i < dates.length; i++) {
    const stamp = dates[i];
    if (stamp == null) continue;
    if (to != null && stamp < to) outOfOrder = true;
    from = Math.min(from ?? stamp, stamp);
    to = Math.max(to ?? stamp, stamp);
  }
  return { from, to, outOfOrder };
}

// Rebuild only calendar-dependent fields. No original file or Wasm download is needed.
export function localCalendar(report) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const group of report.groups) {
    Object.assign(group, dateBounds(group.dates));
    const ranges = group.sections.filter(
      (s) =>
        s.kind === "recent" &&
        s.uid.includes("-") &&
        (report.zone !== zone || (rolling(s.uid.slice(7)) && !s.period)),
    );
    if (report.zone === zone && !ranges.length) continue;
    const dates = group.dates.map(day);
    const days = new Set(dates);
    days.delete(null);
    group.days = days.size;
    const values = singles(group);
    const plus = new Set(group.plus);
    const failed = new Map(group.dnfs?.map((n, i) => [n, group.failed?.[i]]));
    for (const section of ranges) {
      if (!group.days) {
        section.summary = section.period = null;
        section.incomplete = false;
        continue;
      }
      const key = section.uid.slice(7);
      const [start, end] = calendarRange(key, dates);
      const active = rolling(key) ? new Set() : null;
      const times = [];
      let count = 0,
        penalty = 0,
        misses = 0,
        best = Infinity,
        worst = -Infinity;
      for (let i = 0; i < dates.length; i++) {
        if (dates[i] == null || dates[i] < start || dates[i] > end) continue;
        active?.add(dates[i]);
        count++;
        const value = values?.[i];
        if (value == null) {
          misses++;
          if (report.dnf && failed.get(i + 1) != null) times.push(failed.get(i + 1));
        } else {
          if (plus.has(i + 1)) penalty++;
          best = Math.min(best, value);
          worst = Math.max(worst, value);
          times.push(value);
        }
      }
      if (active) section.period = { start, end, days: active.size };
      section.summary = null;
      section.incomplete = Boolean(
        count &&
          (!values ||
            (!group.plus && group.summary.plus) ||
            (report.dnf && times.length !== count)),
      );
      if (!count || section.incomplete) continue;
      // Same 5% trim as Session::summary. Excluded DNFs fill the slow end first.
      const cut = Math.ceil(count / 20);
      times.sort(ascending);
      section.summary = {
        count,
        ok: count - misses - penalty,
        plus: penalty,
        dnf: misses,
        best: count > misses ? best : null,
        worst: count > misses ? worst : null,
        mean: mean(times),
        avg: count - times.length > cut ? null : mean(times.slice(cut, count - cut)),
      };
    }
  }
  report.zone = zone;
  return report;
}

// Only older snapshots lack quartiles. A distribution may have no matching trend tab.
export function legacyQuartiles(group, section, dnf) {
  const { key, scale } = section;
  const scores =
    key === "single"
      ? singles(group)
      : group.sections.find((s) => s.uid === `trend:${key}`)?.values;
  const sorted = scores?.filter((v) => v != null) ?? [];
  if (!scores && key !== "single") {
    const raw = singles(group);
    if (!raw || (dnf && !group.failed && raw.includes(null))) return [];
    const values = raw.map((v) => v ?? Infinity);
    if (dnf)
      group.dnfs?.forEach((i, j) => {
        values[i - 1] = group.failed[j];
      });
    const cut = key.startsWith("ao") ? Math.ceil(scale / 20) : 0;
    for (let end = scale; end <= values.length; end++) {
      const window = values.slice(end - scale, end);
      const value = mean(cut ? window.sort(ascending).slice(cut, -cut) : window);
      if (Number.isFinite(value)) sorted.push(value);
    }
  }
  if (!sorted.length || sorted.length !== section.bins.reduce((sum, b) => sum + b[1], 0)) return [];
  sorted.sort(ascending);
  return [1, 2, 3].map((k) => {
    const rank = (sorted.length * k) / 4;
    return Math.round((sorted[Math.ceil(rank) - 1] + sorted[Math.floor(rank)]) / 2);
  });
}
