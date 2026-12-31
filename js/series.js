import { t } from "./locale.js";
import { applies, kinds } from "./state.js";
import { rolling } from "./stats.js";
import { icon, num, safe } from "./ui-manager.js";

// The UI uses milliseconds so 0 (automatic) is independent of the bin size Rust
// resolves for each session. Only this adapter uses the analyzer's text syntax.
export const defaults = {
  trend: [{ key: "single" }, { key: "ao12" }, { key: "ao100" }, { key: "sr12" }],
  group: [{ key: "single", interval: 500 }],
  pb: [{ key: "single" }, { key: "ao5" }],
  recent: [{ key: "200" }, { key: "10%" }, { key: "2026-01-01" }, { key: "2025-01-01,2025-12-31" }],
  dnf: false,
};

export const derived = (key) => key.startsWith("sr") || rolling(key);

export function analysisOptions(config, change, group) {
  const parts = [];
  if (!group && config.dnf) parts.push("dnfasok");
  if (!change && !group) parts.push("summary");
  for (const kind of change ? [change.kind] : kinds) {
    for (const item of change ? [change.item] : config[kind]) {
      if (!change) {
        if (Boolean(group) !== Boolean(item.scope)) continue;
        if (group && !applies(item, group)) continue;
      }
      const { key, interval } = item;
      if (!derived(key))
        parts.push(
          `${kind === "pb" ? "pbs" : kind}(${key}${kind === "group" ? `,${interval}` : ""})`,
        );
    }
  }
  if (!change && !group) parts.push("commented");
  return parts.join("\n");
}

export function seriesName({ key, interval }, kind) {
  if (kind === "recent") {
    if (rolling(key)) return t(`近 ${key.slice(5)} 天`, `Last ${key.slice(5)} days`);
    if (key.includes("-")) {
      const [start, end = t("最新", "Latest")] = key.split(",");
      return `${start} – ${end}`;
    }
    return t("最近 ", "Last ") + (key.endsWith("%") ? key : num(key) + t(" 次", " solves"));
  }
  if (key.startsWith("sr")) return t("成功率 · 近 ", "Success · last ") + key.slice(2);
  const name = key === "single" ? t("单次", "Single") : key;
  if (interval === undefined) return name;
  return `${name} · ${interval === 0 ? t("自动", "Auto") : `${interval} ms`}`;
}

export function seriesControls(kind, items, selected, readOnly = false) {
  const buttons = items.map((item, i) => {
    const label = safe(seriesName(item, kind));
    const title = readOnly
      ? label
      : (item.scope ? t("仅本分组 · ", "This session only · ") : "") +
        t("选中后再次点击编辑", "Click again when selected to edit");
    return `<div class="stat${item.scope ? " scoped" : ""}">
    <button class="num ${i === selected ? "selected" : ""}" aria-pressed="${i === selected}" data-act="choose" title="${title}" data-kind="${kind}" data-id="${i}">${label}${i === selected ? icon("edit") : ""}</button>
    <button class="remove" data-act="remove" data-kind="${kind}" data-id="${i}" aria-label="${t("删除", "Remove")} ${label}">${icon("close")}</button>
  </div>`;
  });
  return `<div class="series stats"><div class="statStrip">${buttons.join("")}</div><button class="add" data-act="add" data-kind="${kind}" aria-label="${t("新增统计口径", "Add statistic")}">${icon("plus")}</button></div>`;
}
