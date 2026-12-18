import { t } from "./locale.js";
import { $, fmt, num, short } from "./ui-manager.js";
export function plot(s, group, range) {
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
  const accent = color("accent"),
    muted = color("muted"),
    line = color("line"),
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
    let value = null,
      j = 0;
    values = group.dates.map((_, i) => {
      if (s.rows[j]?.i === i + 1) value = s.rows[j++].value;
      return value;
    });
  } else {
    values = s.values;
    first = range ? Math.max(0, N - range) : 0;
  }
  let low = Infinity,
    high = -Infinity;
  for (let i = first; i <= last; i++) {
    const v = values[i];
    if (v != null) {
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  tip.hidden = true;
  if (!Number.isFinite(low)) {
    ctx.fillStyle = muted;
    ctx.font = "14px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(t("此范围内没有有效成绩", "No valid scores in this range"), w / 2, h / 2);
    c.onpointerdown = c.onpointermove = c.onkeydown = c.onpointerleave = c.onblur = null;
    return;
  }
  if (isHist) low = 0;
  const step = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(1, high - low) / 4)));
  const tick =
    [1, 2, 2.5, 5, 10]
      .map((r) => r * step)
      .find((r) => r >= (high - low) / 4 && Number.isInteger(r)) || step * 10;
  if (high === low) {
    low = Math.max(0, low - 500);
    high += 500;
  }
  const unit = high - low === 1000 && tick === 1 ? 250 : tick;
  const min = Math.floor(low / unit) * unit,
    max = Math.ceil(high / unit) * unit;
  const left = String(max / (isHist ? 1 : 1000)).length > 5 ? 57 : 42,
    right = w - 17,
    bottom = h - 28,
    top = 13,
    dx = (right - left) / Math.max(1, last - first + (isHist ? 1 : 0));
  const x = (i) =>
    last === first ? (left + right) / 2 : left + (i - first + (isHist ? 0.5 : 0)) * dx;
  const y = (v) => bottom - ((bottom - top) * (v - min)) / (max - min);
  const format = (v) => String(Number(v.toFixed(3)));
  const label = (i) => (isHist ? format((base + i * s.step) / 1000) : num(i + 1));
  const background = document.createElement("canvas");
  background.width = c.width;
  background.height = c.height;
  ctx.font = "11px Menlo,Consolas,monospace";
  ctx.lineWidth = 1;
  ctx.textAlign = "right";
  for (let i = min; i <= max; i += unit) {
    ctx.fillStyle = muted;
    ctx.fillText(format(i / (isHist ? 1 : 1000)), left - 9, y(i) + 4);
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
  if (isHist) {
    for (let i = 0; i <= last; i++)
      if (values[i]) {
        const height = Math.max(1, bottom - y(values[i]));
        ctx.fillRect(x(i) - dx * 0.44, bottom - height, dx * 0.88, height);
      }
  } else {
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, `${accent}38`);
    grad.addColorStop(1, `${accent}00`);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = !pb && last - first > 2000 ? 1.35 : 2;
    let begin = null;
    for (let i = first; i <= last + 1; i++) {
      const v = values[i];
      if (v != null) {
        if (begin === null) {
          begin = i;
          ctx.beginPath();
          ctx.moveTo(x(i), y(v));
        } else {
          if (pb) ctx.lineTo(x(i), y(values[i - 1]));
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
    if (pb) for (const r of s.rows) dot(r.i - 1, r.value, 3.5);
    if (values[last] != null) dot(last, values[last], 3.5);
  }
  background.getContext("2d").drawImage(c, 0, 0);
  let pos = last;
  function reset() {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(background, 0, 0, w, h);
    tip.hidden = true;
  }
  function inspect(i) {
    reset();
    pos = Math.min(last, Math.max(first, i));
    const v = values[pos],
      xp = x(pos);
    ctx.save();
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(xp, top);
    ctx.lineTo(xp, bottom);
    ctx.stroke();
    ctx.restore();
    if (v != null) dot(pos, v, 4);
    const title = isHist
      ? `${label(pos)} – ${label(pos + 1)} s`
      : `#${num(pos + 1)} · ${short(group.dates[pos])}`;
    tip.innerHTML = `${title}<b>${isHist ? num(v) + t(" 次", " solves") : fmt(v)}</b>`;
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
  c.onpointermove = c.onpointerdown = (e) =>
    inspect(
      Math.round(
        (e.clientX - c.getBoundingClientRect().left - left) / dx + first - (isHist ? 0.5 : 0),
      ),
    );
  c.onpointerleave = (e) => {
    if (e.pointerType === "mouse") reset();
  };
  c.onblur = reset;
  c.onkeydown = (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      inspect(pos + (e.key === "ArrowLeft" ? -1 : 1));
    } else if (e.key === "Escape") reset();
  };
}
