import { t } from "./locale.js";
import { icon, num, safe } from "./ui-manager.js";

// The UI uses milliseconds so 0 (automatic) is independent of the bin size Rust
// resolves for each session. Only this adapter uses the analyzer's text syntax.
export const defaults = {
  trend: [{ key: "single" }, { key: "ao12" }, { key: "ao100" }],
  group: [{ key: "single", interval: 500 }],
  pb: [{ key: "single" }, { key: "ao5" }],
  recent: ["200", "10%", "2026-01-01", "2025-01-01,2025-12-31"].map((key) => ({ key })),
  dnf: false,
};

export function analysisOptions(config) {
  return [
    "summary",
    ...(config.dnf ? ["dnfasok"] : []),
    ...config.trend.map(({ key }) => `trend(${key})`),
    ...config.group.map(({ key, interval }) => `group(${key},${interval})`),
    ...config.pb.map(({ key }) => `pbs(${key})`),
    ...config.recent.map(({ key }) => `recent(${key})`),
    "commented",
  ].join("\n");
}

export function seriesName({ key, interval }, kind) {
  if (kind === "recent") {
    if (key.includes("-")) {
      const [start, end = t("最新", "Latest")] = key.split(",");
      return `${start} – ${end}`;
    }
    return t("最近 ", "Last ") + (key.endsWith("%") ? key : num(key) + t(" 次", " solves"));
  }
  const name = key === "single" ? t("单次", "Single") : key;
  if (interval === undefined) return name;
  return `${name} · ${interval === 0 ? t("自动", "Auto") : `${interval} ms`}`;
}

export function seriesControls(kind, items, selected) {
  const buttons = items.map((item, i) => {
    const label = safe(seriesName(item, kind));
    return `<div class="stat">
    <button class="num ${i === selected ? "selected" : ""}" aria-pressed="${i === selected}" data-act="choose" data-id="${i}">${label}</button>
    <button class="remove" data-act="remove" data-kind="${kind}" data-id="${i}" aria-label="${t("删除", "Remove")} ${label}">${icon("close")}</button>
  </div>`;
  });
  return `<div class="series stats">${buttons.join("")}<button class="add" data-act="add" data-kind="${kind}" aria-label="${t("新增统计口径", "Add statistic")}">${icon("plus")}</button></div>`;
}
