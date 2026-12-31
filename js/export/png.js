import { renderChart } from "../charts.js";
import { t } from "../locale.js";
import { seriesName } from "../series.js";
import { dateBounds } from "../stats.js";
import { fmt, num, short } from "../ui-manager.js";

export const sizes = {
  "16:9": [2560, 1440],
  "4:3": [2400, 1800],
};
const colors = [
  ["#232425", "#f1eee7", "#aaa9a4", "#3a3b3b", "#ffca60", "#88c9c3"],
  ["#faf8f2", "#302c25", "#746c60", "#e6dfd3", "#a34516", "#216d69"],
  ["#101e36", "#ecf5ff", "#9cb6d2", "#253b58", "#74c7ff", "#fbb578"],
  ["#102e28", "#effff9", "#a3c7b8", "#25473c", "#72e5b0", "#ffd590"],
  ["#271e3d", "#fff6ff", "#c6b6db", "#443258", "#c2a1ff", "#7ee0d9"],
];
export function chartTitle(s) {
  const title = {
    trend: t("趋势", "Trends"),
    group: t("分布", "Distribution"),
    pb: t("PB 历史", "PB history"),
  };
  return `${title[s.kind]} · ${seriesName(s, s.kind)}`;
}

function metrics(s, range) {
  if (s.kind === "group") return [25, 50, 75].map((p, i) => [`P${p}`, fmt(s.quartiles?.[i])]);
  if (s.kind === "pb")
    return [
      [t("首次", "First"), fmt(s.rows[0].value)],
      [t("当前", "Current"), fmt(s.rows.at(-1).value)],
      [t("PB 次数", "Records"), num(s.rows.length)],
    ];
  let best = null,
    count = 0;
  for (let i = Math.max(0, s.values.length - range); i < s.values.length; i++) {
    const v = s.values[i];
    if (v == null) continue;
    count++;
    if (best === null || (s.rate ? v > best : v < best)) best = v;
  }
  const format = (v) => (s.rate && v != null ? `${v.toFixed(1)}%` : fmt(v));
  return [
    [t("最新", "Latest"), format(s.values.at(-1))],
    [t("最佳", "Best"), format(best)],
    [t("有效点数", "Valid points"), num(count)],
  ];
}

export function paint(canvas, group, { s, range, axis }, options) {
  const [width, height] = sizes[options.ratio];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const [bg, text, muted, line, accent, guide] = colors[options.palette];
  const palette = { bg, muted, line, accent, guide };
  const w = 820,
    h = (w * height) / width;
  const pad = 36,
    inner = w - pad * 2;
  ctx.scale(width / w, width / w);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  function label(value, x, y, size, color, maxWidth = inner, bold = false) {
    ctx.fillStyle = color;
    ctx.font = `${bold ? 650 : 450} ${size}px system-ui`;
    ctx.fillText(value, x, y, maxWidth);
  }
  ctx.fillStyle = accent;
  ctx.fillRect(pad, 26, 21, 4);
  label(chartTitle(s), pad + 31, 33, 14, accent, inner - 31, true);
  const n = group.summary.count,
    first = range ? n - range : 0;
  const span = `#${num(first + 1)} – #${num(n)}`;
  let top = 40;
  if (options.title) {
    label(options.title, pad, top + 35, 29, text, inner, true);
    top += 47;
  }
  const bounds = options.date ? dateBounds(group.dates, first) : null;
  const meta = [
    options.name ? group.name : "",
    span,
    bounds?.from != null ? `${short(bounds.from)} – ${short(bounds.to)}` : "",
  ].filter(Boolean);
  label(meta.join("   ·   "), pad, top + 17, 14, muted);
  top += 33;
  if (options.metrics) {
    const column = inner / 3;
    for (const [i, [key, value]] of metrics(s, n - first).entries()) {
      label(key, pad + column * i, top + 18, 13, muted);
      label(value, pad + column * i, top + 46, 24, i === 1 ? accent : text, column - 12, true);
    }
    top += 65;
  }
  const pin = options.pin;
  ctx.save();
  ctx.translate(pad, top);
  renderChart(ctx, s, group, {
    w: inner,
    h: h - top - (pin ? 91 : 60),
    range,
    color: (key) => palette[key],
    guides: Boolean(options.guides),
    pin,
  });
  ctx.restore();
  if (pin) {
    const reading =
      options.date || s.kind === "group"
        ? pin.text
        : pin.text.replace(` · ${short(group.dates[pin.pos])}`, "");
    label(reading, pad, h - 59, 14, guide, inner, true);
  }
  ctx.fillStyle = line;
  ctx.fillRect(pad, h - 42, inner, 1);
  label(axis, pad, h - 17, 12, muted, inner / 2 - 8);
  if (options.signature?.trim()) {
    ctx.textAlign = "right";
    label(options.signature.trim(), w - pad, h - 17, 13, accent, inner / 2, true);
  }
}

export function encode(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG"))), "image/png"),
  );
}
