import { t } from "./locale.js";
import { singles, windowMedian } from "./stats.js";
import { $, fmt, num, short } from "./ui-manager.js";
// Only reduce the drawing path. Gaps end a column, even within one pixel.
export function* points(values, first, last, x) {
  let i = first;
  while (i <= last) {
    const start = i;
    if (values[i] == null) {
      yield i++;
      continue;
    }
    const pixel = Math.floor(x(i));
    let low = i,
      high = i;
    while (++i <= last && values[i] != null && Math.floor(x(i)) === pixel) {
      if (values[i] < values[low]) low = i;
      if (values[i] > values[high]) high = i;
    }
    yield start;
    if (i - start > 2) {
      const a = Math.min(low, high),
        b = Math.max(low, high);
      if (a > start && a < i - 1) yield a;
      if (b !== a && b > start && b < i - 1) yield b;
    }
    if (i - 1 > start) yield i - 1;
  }
  yield last + 1;
}

function lastAt(rows, number) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((rows[mid].i ?? rows[mid]) <= number) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

// Measure within the painted bar, excluding the gaps on both sides.
const barRatio = 0.88;
export function cuts(counts, total) {
  const lines = [];
  let before = 0;
  for (const [i, count] of counts.entries()) {
    while (count && lines.length < 3) {
      const percent = 25 * (lines.length + 1);
      const rank = (total * percent) / 100;
      if (rank > before + count) break;
      lines.push({ i, percent, fraction: (rank - before) / count });
    }
    before += count;
  }
  return lines;
}

export function plot(s, group, range, showWindow) {
  const c = $("canvas"),
    tip = $("tip");
  if (!c) return;
  const w = c.clientWidth,
    h = c.clientHeight,
    dpr = Math.min(3, devicePixelRatio || 1);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext("2d"),
    css = getComputedStyle(document.documentElement),
    color = (n) => css.getPropertyValue(`--${n}`).trim();
  ctx.scale(dpr, dpr);
  tip.hidden = true;
  const chart = renderChart(ctx, s, group, { range, w, h, color });
  if (!chart) {
    c.onpointerdown = c.onpointermove = c.onkeydown = c.onpointerleave = c.onblur = null;
    return;
  }
  bindChart(c, tip, ctx, s, group, showWindow, w, h, chart);
}

export function renderChart(ctx, s, group, { range, w, h, color, guides = true, pin }) {
  const accent = color("accent"),
    muted = color("muted"),
    line = color("line"),
    guide = color("guide"),
    isHist = s.kind === "group",
    pb = s.kind === "pb",
    N = group.summary.count;
  let values,
    first = 0,
    last = N - 1,
    base = 0;
  if (isHist) {
    base = s.bins[0][0];
    last = Math.round((s.bins.at(-1)[0] - base) / s.step);
    values = Array(last + 1).fill(0);
    for (const [ms, count] of s.bins) values[Math.round((ms - base) / s.step)] = count;
  } else if (pb) {
    values = s.rows.map((r) => r.value);
  } else {
    values = s.values;
    first = range ? Math.max(0, N - range) : 0;
  }
  let low = Infinity,
    high = -Infinity;
  for (let i = first; i < values.length; i++) {
    const v = values[i];
    if (v != null) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  if (!Number.isFinite(low)) {
    ctx.fillStyle = muted;
    ctx.font = "14px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(t("此范围内没有有效成绩", "No valid scores in this range"), w / 2, h / 2);
    return;
  }
  const trimmed = s.key.startsWith("ao");
  const reference =
    guides && s.kind === "trend" && !s.rate
      ? trimmed
        ? group.summary.avg
        : group.summary.mean
      : null;
  const title = trimmed ? t("全组去尾平均", "Group avg") : t("全组平均用时", "Group mean");
  const score = fmt(reference);
  let gutter = 17;
  if (reference != null) {
    low = Math.min(low, reference);
    high = Math.max(high, reference);
    ctx.font = "11px system-ui";
    const width = ctx.measureText(title).width;
    ctx.font = "12px Menlo,Consolas,monospace";
    gutter = Math.ceil(Math.max(width, ctx.measureText(score).width)) + 12;
  }
  if (s.rate) {
    low = 0;
    high = 100;
  }
  if (isHist) low = 0;
  if (high === low) {
    low = Math.max(0, low - 500);
    high += 500;
  }
  const target = (high - low) / Math.max(4, Math.min(5, Math.floor(h / 55)));
  const step = Math.max(1, 10 ** Math.floor(Math.log10(target)));
  const unit =
    [1, 2, 2.5, 5, 10].map((n) => n * step).find((n) => n >= target && Number.isInteger(n)) ??
    step * 10;
  const min = Math.floor(low / unit) * unit,
    max = Math.ceil(high / unit) * unit;
  const left = String(max / (isHist ? 1 : 1000)).length > 5 ? 57 : 42,
    right = w - gutter,
    bottom = h - 28,
    top = 13,
    dx = (right - left) / Math.max(1, last - first + (isHist ? 1 : 0));
  const x = (i) =>
    last === first ? (left + right) / 2 : left + (i - first + (isHist ? 0.5 : 0)) * dx;
  const y = (v) => bottom - ((bottom - top) * (v - min)) / (max - min);
  const format = (v) => String(Number(v.toFixed(3)));
  const label = (i) => (isHist ? format((base + i * s.step) / 1000) : num(i + 1));
  ctx.font = "11px Menlo,Consolas,monospace";
  ctx.lineWidth = 1;
  ctx.textAlign = "right";
  for (let i = min; i <= max; i += unit) {
    ctx.fillStyle = muted;
    ctx.fillText(s.rate ? `${i}%` : format(i / (isHist ? 1 : 1000)), left - 9, y(i) + 4);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(left, y(i));
    ctx.lineTo(right, y(i));
    ctx.stroke();
  }
  const ticks = Math.min(w < 470 ? 3 : 6, last - first);
  ctx.textAlign = "center";
  for (let i = 0; i <= ticks; i++) {
    const at = first + Math.round((i * (last - first)) / (ticks || 1)),
      str = label(at);
    ctx.fillText(str, Math.min(w - ctx.measureText(str).width / 2, x(at)), h - 5);
  }
  ctx.strokeStyle = ctx.fillStyle = accent;
  const dot = (i, v, size) => {
    ctx.beginPath();
    ctx.arc(x(i), y(v), size, 0, Math.PI * 2);
    ctx.fill();
  };
  const total = isHist ? values.reduce((a, b) => a + b, 0) : 0;
  const marks = (guides || pin?.percent) && isHist ? cuts(values, total) : [];
  const scores = s.quartiles ?? [];
  if (reference != null) {
    const yy = y(reference);
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = guide;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(left, yy);
    ctx.lineTo(right, yy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(right, yy, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = "left";
    ctx.font = "11px system-ui";
    ctx.fillText(title, right + 8, yy - 2);
    ctx.font = "12px Menlo,Consolas,monospace";
    ctx.fillText(score, right + 8, yy + 12);
    ctx.restore();
  }
  if (pb) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    let lastValue;
    for (const r of s.rows) {
      if (lastValue == null) ctx.moveTo(x(r.i - 1), y(r.value));
      else {
        ctx.lineTo(x(r.i - 1), y(lastValue));
        ctx.lineTo(x(r.i - 1), y(r.value));
      }
      lastValue = r.value;
    }
    ctx.lineTo(x(last), y(lastValue));
    ctx.stroke();
    ctx.lineTo(x(last), bottom);
    ctx.lineTo(x(s.rows[0].i - 1), bottom);
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, `${accent}38`);
    grad.addColorStop(1, `${accent}00`);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.fillStyle = accent;
    for (const r of s.rows) dot(r.i - 1, r.value, 3.5);
  } else if (isHist) {
    for (let i = 0; i <= last; i++)
      if (values[i]) {
        const height = Math.max(1, bottom - y(values[i]));
        ctx.fillRect(x(i) - (dx * barRatio) / 2, bottom - height, dx * barRatio, height);
      }
    ctx.save();
    for (const mark of marks) {
      mark.x = x(mark.i) + (mark.fraction - 0.5) * dx * barRatio;
      if (!guides) continue;
      const edge = Math.min(bottom - 1, y(values[mark.i]));
      ctx.lineWidth = mark.percent === 50 ? 2 : 1.5;
      ctx.strokeStyle = guide;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(mark.x, top);
      ctx.lineTo(mark.x, edge);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = color("bg");
      ctx.lineWidth += 1.5;
      ctx.beginPath();
      ctx.moveTo(mark.x, edge);
      ctx.lineTo(mark.x, bottom);
      ctx.stroke();
      ctx.lineWidth -= 1.5;
      ctx.strokeStyle = guide;
      ctx.stroke();
      ctx.fillStyle = guide;
      ctx.beginPath();
      ctx.arc(mark.x, top, mark.percent === 50 ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else {
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, `${accent}38`);
    grad.addColorStop(1, `${accent}00`);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = last - first > 2000 ? 1.35 : 2;
    let begin = null;
    for (const i of points(values, first, last, x)) {
      const v = values[i];
      if (v != null) {
        if (begin === null) {
          begin = i;
          ctx.beginPath();
          ctx.moveTo(x(i), y(v));
        } else {
          ctx.lineTo(x(i), y(v));
        }
      } else if (begin !== null) {
        if (begin === i - 1) dot(begin, values[begin], 3);
        else {
          ctx.stroke();
          ctx.lineTo(x(i - 1), bottom);
          ctx.lineTo(x(begin), bottom);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          ctx.fillStyle = accent;
        }
        begin = null;
      }
    }
    if (values[last] != null) dot(last, values[last], 3.5);
  }
  if (pin) {
    const { pos, percent } = pin;
    const mark = marks.find((m) => m.percent === percent);
    const value = pb ? s.rows[lastAt(s.rows, pos + 1)]?.value : values[pos];
    const px = mark?.x ?? x(pos);
    ctx.strokeStyle = ctx.fillStyle = guide;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, bottom);
    ctx.stroke();
    if (value != null && !mark) dot(pos, value, 5);
  }
  return {
    isHist,
    pb,
    first,
    last,
    values,
    marks,
    scores,
    total,
    x,
    y,
    dx,
    left,
    top,
    bottom,
    dot,
    label,
    guide,
    muted,
  };
}

function bindChart(c, tip, ctx, s, group, showWindow, w, h, chart) {
  const {
    isHist,
    pb,
    first,
    last,
    values,
    marks,
    scores,
    total,
    x,
    y,
    dx,
    left,
    top,
    bottom,
    dot,
    label,
    guide,
    muted,
  } = chart;
  const background = document.createElement("canvas");
  background.width = c.width;
  background.height = c.height;
  background.getContext("2d").drawImage(c, 0, 0);
  let pos = last,
    activeMark;
  function activate() {
    if (!pb) {
      if (!isHist && s.scale > 1 && values[pos] == null)
        showWindow(Math.max(0, pos + 1 - s.scale), pos);
      return;
    }
    const r = s.rows[lastAt(s.rows, pos + 1)];
    if (!r) return;
    const row = document.querySelector(`details[data-pb="${r.i}"]`);
    if (row) {
      row.open = true;
      row.querySelector("summary").focus();
      row.scrollIntoView({ block: "nearest" });
    }
  }
  const bar = $("cursor"),
    live = $("reading");
  const pinned = bar.hidden ? null : bar.dataset.pos;
  // Keep the numeric editor mounted when a mobile keyboard resizes the viewport.
  if (!bar.firstChild)
    bar.innerHTML = `<button type="button" aria-label="${t("上一次", "Previous")}">−</button>
  <input class="exact num" aria-label="${t("跳转编号", "Go to number")}" type="number" required inputmode="numeric" min="${first + 1}" max="${last + 1}">
  <button type="button" aria-label="${t("下一次", "Next")}">+</button>
  <button type="button">${t("明细", "Details")}</button>`;
  const [prev, next, details] = bar.querySelectorAll("button"),
    jump = bar.querySelector("input");
  const quartiles = $("quartiles");
  function selectMark(mark) {
    if (!quartiles) return;
    for (const [i, button] of Array.from(quartiles.children).entries())
      button.setAttribute("aria-pressed", Boolean(mark && marks[i] === mark));
  }
  if (quartiles) {
    for (const [i, button] of Array.from(quartiles.children).entries()) {
      const mark = marks[i];
      button.onfocus = button.onclick = () => pin(mark.i, mark);
    }
  }
  function pin(i, mark) {
    inspect(i, mark);
    selectMark(mark);
    bar.dataset.mark = mark?.percent ?? "";
    bar.hidden = false;
    bar.dataset.pos = pos;
    jump.value = pos + 1;
    prev.disabled = pos === first;
    next.disabled = pos === last;
    details.hidden = pb ? s.rows[0].i > pos + 1 : isHist || s.scale === 1 || values[pos] != null;
    live.textContent = Array.from(tip.childNodes, (n) => n.textContent).join(" ");
  }
  prev.onclick = () => pin(pos - 1);
  next.onclick = () => pin(pos + 1);
  details.onclick = activate;
  jump.onchange = () => (jump.validity.valid ? pin(jump.valueAsNumber - 1) : jump.reportValidity());
  jump.onkeydown = (e) => {
    if (e.key === "Enter") jump.onchange();
  };
  function unpin() {
    selectMark();
    bar.hidden = true;
    live.textContent = "";
    reset();
  }
  bar.onkeydown = (e) => {
    if (e.key === "Escape") {
      unpin();
      c.focus({ preventScroll: true });
    }
  };
  if (quartiles) quartiles.onkeydown = bar.onkeydown;
  c.onclick = (e) => {
    if (e.pointerType === "mouse" && (pb || (!isHist && s.scale > 1 && values[pos] == null))) {
      activate();
      return;
    }
    pin(pos, activeMark);
  };
  function reset() {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(background, 0, 0, w, h);
    tip.hidden = true;
  }
  function inspect(i, mark) {
    reset();
    activeMark = mark;
    pos = Math.min(last, Math.max(first, i));
    const number = pos + 1;
    const record = pb ? lastAt(s.rows, number) : -1;
    const best = pb ? s.rows[record] : null;
    const v = pb ? best?.value : values[pos],
      xp = mark?.x ?? x(pos);
    ctx.save();
    ctx.strokeStyle = mark ? guide : muted;
    ctx.lineWidth = mark ? 2 : 1;
    ctx.setLineDash(mark ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(xp, top);
    ctx.lineTo(xp, bottom);
    ctx.stroke();
    ctx.restore();
    if (v != null && !mark) dot(pos, v, 4);
    const name = s.key === "single" ? t("单次", "Single") : s.key;
    let title = `#${num(number)}${group.dates ? ` · ${short(group.dates[pos])}` : ""}`,
      value = fmt(v),
      detail = "";
    if (mark) {
      const q = mark.percent;
      const ms = scores[marks.indexOf(mark)];
      title =
        t(`第 ${q} 百分位`, `${q}th percentile`) + (q === 50 ? t(" · 中位数", " · Median") : "");
      value = Number.isFinite(ms)
        ? `${name} · ${fmt(ms)}`
        : t("请重新分析以获取成绩", "Reanalyze for exact times");
      detail =
        num(total) +
        (s.scale === 1 ? t(" 次有效单次", " valid solves") : t(" 个有效窗口", " valid windows"));
    } else if (isHist) {
      title = `${label(pos)} ≤ t < ${label(pos + 1)} s`;
      value = `${num(v)} / ${num(total)}`;
      detail = s.scale === 1 ? t("有效单次", "Valid solves") : t("有效窗口", "Valid windows");
    } else if (s.rate) {
      value =
        t("成功 ", "Success ") +
        (v == null ? "—" : `${Math.round((v * s.scale) / 100)} / ${s.scale} · ${v.toFixed(1)}%`);
      detail =
        v == null
          ? t("窗口未满", "Incomplete window")
          : t("成功单次中位数 ", "Median success ") +
            fmt(windowMedian(singles(group), number, s.scale));
    } else if (pb) {
      title = t("截至 ", "As of ") + title;
      value = `${name} PB · ${value}`;
      if (!best)
        detail =
          number < s.scale
            ? t("窗口未满", "Incomplete window")
            : t("尚无有效成绩", "No valid result yet");
      else if (best.i === number)
        detail =
          record === 0
            ? t("首次 PB", "First PB")
            : t("本次刷新 · 快了 ", "New PB · faster by ") +
              fmt(s.rows[record - 1].value - best.value) +
              " s";
      else
        detail =
          t("创于 #", "Set at #") +
          num(best.i) +
          t(" · 已保持 ", " · held for ") +
          num(number - best.i) +
          t(" 次", " solves");
    } else {
      value = `${name} · ${value}`;
      if (number < s.scale)
        detail = t("还需 ", "Need ") + num(s.scale - number) + t(" 次才满窗口", " more solves");
      else {
        if (s.scale > 1) detail = `#${num(number - s.scale + 1)}–${num(number)}`;
        if (v == null) {
          const dnfs = group.dnfs
            ? lastAt(group.dnfs, number) - lastAt(group.dnfs, number - s.scale)
            : null;
          detail +=
            s.scale === 1
              ? "DNF"
              : ` · DNF ${dnfs ?? "—"}` +
                t("，最多允许 ", " · allowed ") +
                (s.key.startsWith("ao") ? Math.ceil(s.scale / 20) : 0);
        }
      }
    }
    tip.replaceChildren(title);
    const strong = document.createElement("b");
    strong.textContent = value;
    tip.append(strong);
    // A long tail can compress several quartiles into a single screen pixel.
    if (mark)
      marks.forEach((other, index) => {
        if (other !== mark && Math.abs(other.x - xp) < 3 && Number.isFinite(scores[index])) {
          const row = document.createElement("div");
          row.textContent = `P${other.percent} · ${fmt(scores[index])}`;
          tip.append(row);
        }
      });
    tip.append(detail);
    tip.hidden = false;
    tip.style.left = `${Math.max(
      0,
      Math.min(
        w - tip.offsetWidth,
        xp + tip.offsetWidth + 16 > w ? xp - tip.offsetWidth - 12 : xp + 12,
      ),
    )}px`;
    tip.style.top = `${Math.max(0, Math.min(bottom - tip.offsetHeight, (v == null ? top : y(v)) - 32))}px`;
  }
  function pointer(e, hover = false) {
    const box = c.getBoundingClientRect(),
      px = e.clientX - box.left,
      py = e.clientY - box.top;
    let nearest,
      distance = e.pointerType === "touch" ? 11 : 5;
    if (py >= top - 4 && py <= bottom) {
      for (const mark of marks) {
        const d = Math.abs(mark.x - px);
        if (d < distance) {
          nearest = mark;
          distance = d;
        }
      }
    }
    if (hover && !nearest && !bar.hidden) {
      restorePin();
      return;
    }
    inspect(nearest?.i ?? Math.round((px - left) / dx + first - (isHist ? 0.5 : 0)), nearest);
  }
  let dragging = false;
  c.onpointerdown = (e) => {
    dragging = true;
    pointer(e);
  };
  c.onpointermove = (e) => {
    if (bar.hidden || dragging || isHist) pointer(e, !dragging);
  };
  c.onpointerup = () => {
    dragging = false;
  };
  c.onpointercancel = () => {
    dragging = false;
    unpin();
  };
  c.onpointerleave = (e) => {
    if (e.pointerType === "mouse") {
      dragging = false;
      if (bar.hidden) reset();
      else if (isHist) restorePin();
    }
  };
  c.onblur = () => {
    if (bar.hidden) reset();
  };
  c.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      pin(
        e.key === "Home" ? first : e.key === "End" ? last : pos + (e.key === "ArrowLeft" ? -1 : 1),
      );
    } else if (!isHist && e.key === "Enter") {
      e.preventDefault();
      activate();
    } else if (e.key === "Escape") unpin();
  };
  c.pin = pin;
  c.dismiss = unpin;
  function restorePin() {
    inspect(
      +bar.dataset.pos,
      marks.find((m) => m.percent === Number(bar.dataset.mark)),
    );
  }
  if (pinned != null) restorePin();
}
