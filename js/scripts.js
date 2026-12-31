import { plot } from "./charts.js";
import { modal } from "./dialogs.js";
import { revealScramble } from "./example.js";
import { diagnostic, dictionary, t } from "./locale.js";
import { seriesControls, seriesName } from "./series.js";
import {
  restoreSeries,
  selectedIndex,
  sessionIndex,
  uid,
  visible,
  withoutSeries,
} from "./state.js";
import {
  adjacent,
  day,
  isoDay,
  legacyQuartiles,
  pbWindow,
  singles,
  solveReader,
  success,
} from "./stats.js";
import { $, btn, fmt, icon, num, optionsRow, pad, safe, short } from "./ui-manager.js";

export let report,
  filename,
  groupIndex = 0;
let loading = true,
  isExample,
  saveIssue,
  legacy,
  undo,
  section = "trend",
  query = "",
  noteState = "",
  backNote,
  page = 0,
  range = 0,
  choice = {},
  drawChart;
export let activeChart;
const expanded = new Set();
const currentGroup = () => report.groups[groupIndex],
  entriesOf = (k) => visible(report.config[k], currentGroup()),
  sectionsOf = (k) => currentGroup().sections.filter((s) => s.kind === k);
export const total = () => report.groups.reduce((a, b) => a + b.summary.count, 0);

export function show(
  data,
  label,
  { reset = true, change, selection, removed, moved, sample, issue } = {},
) {
  const previous = !reset && report ? currentGroup() : null;
  report = data;
  isExample = sample;
  saveIssue = issue;
  if (moved == null) undo = removed;
  legacy = null;
  filename = label;
  // Reordered imports keep the original session, regardless of its display rank.
  groupIndex = sessionIndex(data.groups, previous);
  backNote = null;
  if (reset) {
    section = "trend";
    choice = {};
    expanded.clear();
    query = noteState = "";
    page = range = 0;
  }
  if (selection) Object.assign(choice, selection);
  if (change) {
    section = change.kind;
    choice[section] = uid(section, change.item);
  }
  if (change?.kind === "recent" && change.previous && expanded.delete(change.previous.key))
    expanded.add(change.item.key);
  render();
  if (section === "recent" && (change || selection || moved != null)) {
    const rows = document.querySelectorAll(".range");
    const index = moved ?? selectedIndex(sectionsOf("recent"), choice.recent);
    const target =
      rows[index]?.querySelector(moved != null ? ".grip" : "[data-act=edit]") ??
      document.querySelector(".add");
    target?.focus({ preventScroll: true });
    if (moved != null || (change && !change.previous)) target?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (change || selection) {
    const tags = document.querySelectorAll(".stats [data-act=choose]");
    const focus =
      removed?.kind === section
        ? tags[Math.min(removed.position, tags.length - 1)]
        : document.querySelector(".stats .selected");
    (focus ?? document.querySelector(".stats .add"))?.focus({ preventScroll: true });
  }
}

export function undoRemoval() {
  return undo && { data: restoreSeries(report, undo), selection: { [undo.kind]: undo.selected } };
}

export function removeSeries(kind, index) {
  const items = sectionsOf(kind);
  const selected = items[selectedIndex(items, choice[kind])]?.uid;
  const next = withoutSeries(
    report,
    kind,
    report.config[kind].indexOf(entriesOf(kind)[index]),
    selected,
    currentGroup(),
  );
  return { removed: next.undo, data: next.data, selection: { [kind]: next.selected } };
}

export function showLegacy(fragment, label, language) {
  legacy = document.createElement("article");
  legacy.className = "markdown";
  legacy.id = "markdown-content";
  legacy.lang = language;
  legacy.append(fragment);
  filename = label;
  render();
}

export function importControls() {
  return `<p>${t("在 csTimer 中选择“导出到文件”。数据仅在浏览器内处理，刷新后恢复上次成功的分析。", "Use Export to file in csTimer. Data stays in your browser. Reload to restore your last successful report.")}</p>
 <button data-drop class="drop" data-act="browse">
   ${icon("load")}${t("选择或拖入 .txt 文件", "Choose or drop a .txt file")}
   <small>csTimer · UTF-8</small>
 </button>
 <div class="actions">
   <button class="primary" data-act="sample">${t("使用示例数据", "Use example file")}</button>
 </div>`;
}

function shell(body) {
  const main = $("main");
  const light = document.documentElement.classList.contains("light");
  const status = report
    ? `<button data-act="info">${icon("list")}${t("分析详情", "Analysis details")} · ${t("计算", "Compute")} ${Number(report.time)} ms</button>`
    : "";
  main.innerHTML = `
  <header>
    <div class="brand">
      ${icon("cube")}${dictionary.title}
      <small title="${safe(main.dataset.history)}">${safe(main.dataset.version)}</small>
    </div>
    <div class="tool">
      ${btn("import", "load", t("导入文件", "Import"), true)}
      ${report ? btn("export", "download", t("导出", "Export"), true) : ""}
      <span class="spacer"></span>
      ${btn("lang", "lang", t("切换至英文", "简体中文"))}
      ${btn("theme", light ? "light" : "dark", t("外观", "Appearance"))}
      ${btn("help", "help", t("帮助", "Help"))}
    </div>
  </header>
  <p id="error-message" class="warning" role="alert"></p>
  ${body}
  <footer>
    ${status}
    <div class="row">
      <button data-act="help">${t("使用说明", "Help")}</button>
      <button data-act="changes">${t("更新日志", "Changelog")}</button>
      <button data-act="feedback">${t("反馈", "Feedback")}</button>
      <a href="https://www.cstimer.net/" target="_blank" rel="noopener">csTimer ${icon("arrow")}</a>
      <a href="https://github.com/Somnia1337/csTimer-Analyzer-web" target="_blank" rel="noopener">GitHub ${icon("arrow")}</a>
    </div>
  </footer>`;
}

function metrics(s) {
  const rows = [
    [t("最快单次", "Best"), s.best],
    [t("最慢单次", "Worst"), s.worst],
    [t("平均用时", "Mean"), s.mean],
    [t("去尾平均", "Average"), s.avg],
  ];
  const body = rows
    .map(([k, val], i) => {
      const str = i === 3 && s.count >= 3 && val == null ? "DNF" : fmt(val);
      const size = str.length > 9 ? "xlong" : str.length > 6 ? "long" : "";
      const unit = val != null && val < 60000 ? `<em>${t("秒", "s")}</em>` : "";
      return `<div><dt>${i ? "" : icon("pb")}${k}</dt><dd class="${i ? "" : "accent "}${size}">${str}${unit}</dd></div>`;
    })
    .join("");
  const states = [
    ["OK", s.ok],
    ["+2", s.plus],
    ["DNF", s.dnf],
  ]
    .map(([key, count], i) => {
      const ratio = i ? `<i>${((100 * count) / s.count).toFixed(2)}%</i>` : "";
      return `<span>${key}<b>${num(count)}</b>${ratio}</span>`;
    })
    .join("");
  return `<dl class="metrics">${body}</dl><div class="states">${states}${s === currentGroup().summary ? `<button data-act="info" class="${report.dnf ? "accent" : ""}">${report.dnf ? t("平均含 DNF", "DNF included") : t("DNF 设置", "DNF settings")}</button>` : ""}</div>`;
}
function dateRange(a) {
  if (a.from == null)
    return `<div class="dates">${num(a.summary.count)}${t(" 次复原", " solves")}</div>`;
  const span = Math.max(a.days, day(a.to) - day(a.from) + 1);
  return `<div class="dates">
    <span>${num(a.summary.count)}${t(" 次复原", " solves")}</span>
    <span>${short(a.from)} – ${short(a.to)}</span>
    <span>${t("练习 ", "Active ")}${num(a.days)} / ${num(span)}${t(" 天", " days")} (${((100 * a.days) / span).toFixed(1)}%)</span>
  </div>`;
}

export function finishLoading() {
  if (loading && !report && !legacy) {
    loading = false;
    render();
  }
}

function saveStatus() {
  if (!saveIssue) return "";
  const action =
    saveIssue === "cacheError"
      ? `<button class="textbtn" data-act="export">${t("导出报告", "Export report")}</button>`
      : `<button class="textbtn" data-act="reload">${t("载入最新报告", "Load latest report")}</button>`;
  return `<div id="saveStatus" class="row" role="status">${dictionary[saveIssue]}${action}</div>`;
}

export function render() {
  activeChart = drawChart = null;
  document.title = dictionary.title;
  if (!report) {
    if (legacy) {
      shell(`<div class="context row">
        <button data-act="import" id="file2-label">${icon("file")}${safe(filename)}</button>
        <span>${t("旧版报告", "Legacy report")}</span>
      </div>
      <div class="sides toolbar">
        <p>${t("旧报告只保存了静态图。重新导入原文件即可查看交互图表。", "This report contains static images. Import the original file to explore interactive charts.")}</p>
        <button class="primary" data-act="browse">${t("重新导入", "Import file")}</button>
        <button class="textbtn" data-act="sample">${t("查看示例", "View example")}</button>
      </div><div id="legacy"></div>`);
      $("legacy").append(legacy);
    } else if (loading) {
      shell(`<div class="empty" role="status">${t("正在载入分析报告…", "Loading report…")}</div>`);
    } else {
      shell(
        '<section class="welcome"><h1>' +
          t("导入成绩", "Import solves") +
          "</h1>" +
          importControls() +
          "</section>",
      );
    }
    return;
  }
  const group = currentGroup(),
    count = report.groups.length;
  const diagnostics = report.errors.length
    ? `<details class="warning">
    <summary>${t("查看分析提示", "View diagnostics")} (${report.errors.length})</summary>${safe(report.errors.map(diagnostic).join("\n"))}</details>`
    : "";
  shell(`
    <div class="context row">
      ${report.readOnly ? `<span>${t("只读报告", "Read-only report")} · ${report.dnf ? t("平均含 DNF", "DNF included") : t("平均不含 DNF", "DNF excluded")}</span>` : `<button id="file2-label" data-act="import">${icon("file")}${isExample ? `<b class="sampleName">${safe(filename)}</b><b class="sampleImport">${t("示例数据 · 导入我的成绩", "Example · Import my solves")}</b>` : safe(filename)}</button>`}
      <span><button data-act="groups">${count}${t(" 个分组", " sessions")} · ${num(total())}${t(" 次复原", " solves")}${icon("list")}</button></span>
    ${saveStatus()}</div>
    <div class="sides title">
      <div class="row">
        <button data-act="groups" class="groupName"><h1>${safe(group.name)}</h1>${icon("down")}</button>
        <div class="arrows">
          ${btn("prev", "left", t("上一组", "Previous session"))}
          <span>${pad(groupIndex + 1)} / ${pad(count)}</span>
          ${btn("next", "right", t("下一组", "Next session"))}
        </div>
      </div>
      ${dateRange(group)}
    </div>
    ${group.outOfOrder ? `<p class="warning">${t("时间戳有倒序。复原序号、PB 和按次数或比例统计的近期成绩均按导出顺序计算。", "Timestamps are out of order. Solve numbers, PBs and recent counts or percentages follow export order.")}</p>` : ""}
    ${diagnostics}
    ${report.show ? metrics(group.summary) : ""}
    <nav id="nav"></nav>
    ${undo ? `<div class="row undo" role="status">${t("已移除 ", "Removed ")}${safe(seriesName(undo.item, undo.kind))} <button class="textbtn" data-act="undo">${t("撤销", "Undo")}</button></div>` : ""}<section id="panel"></section>`);
  const tabs = [
    ["trend", t("趋势", "Trends")],
    ["group", t("分布", "Distribution")],
    ["pb", t("PB 历史", "PB history")],
    ["recent", t("近期", "Recent")],
    ["notes", t("注释", "Comments")],
  ];
  $("nav").innerHTML = tabs
    .map(
      ([k, v]) =>
        '<button data-act="tab" data-id="' +
        k +
        '">' +
        icon(k) +
        v +
        (k === "notes" ? `<small>${num(sectionsOf(k)[0]?.rows.length ?? 0)}</small>` : "") +
        "</button>",
    )
    .join("");
  $("nav").onscroll = navEdges;
  panel();
}
function navEdges() {
  const nav = $("nav");
  if (!nav) return;
  nav.style.setProperty("--start", nav.scrollLeft > 1 ? "transparent" : "black");
  nav.style.setProperty(
    "--end",
    nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 1 ? "transparent" : "black",
  );
}
function revealSelected(strip, padding) {
  if (!strip || strip.scrollWidth <= strip.clientWidth) return;
  const selected = strip.querySelector(".selected");
  if (!selected) return;
  const box = strip.getBoundingClientRect(),
    item = selected.getBoundingClientRect();
  if (item.left < box.left + padding) strip.scrollLeft += item.left - box.left - padding;
  else if (item.right > box.right - padding) strip.scrollLeft += item.right - box.right + padding;
}
function revealTabs() {
  revealSelected($("nav"), 16);
  revealSelected(document.querySelector(".statStrip"), 4);
  navEdges();
}
function empty(msg) {
  return `<div class="empty">${icon(section || "file")}${safe(msg)}</div>`;
}
function panel(temporary = false) {
  renderPanel(temporary);
  revealTabs();
}
function renderPanel(temporary) {
  activeChart = drawChart = null;
  document.querySelectorAll("#nav button").forEach((b) => {
    b.classList.toggle("selected", b.dataset.id === section);
    b.setAttribute("aria-pressed", b.dataset.id === section);
  });
  const all = sectionsOf(section);
  if (backNote && !choice.trend) temporary = true;
  if (temporary)
    all.push({ kind: "trend", key: "single", scale: 1, values: singles(currentGroup()) });
  if (section === "notes") return notes(all[0]?.rows ?? []);
  if (section === "recent") return recent(all);
  if (!all.length) {
    $("panel").innerHTML =
      `<div class="sides toolbar">${seriesControls(section, [], -1)}</div>` +
      empty(
        report.readOnly
          ? t("本组没有此类口径。", "No statistics for this session.")
          : t("点击 ＋ 添加统计口径。", "Click + to add a statistic."),
      );
    return;
  }
  const id = temporary ? all.length - 1 : selectedIndex(all, choice[section]);
  let s = all[id],
    count = currentGroup().summary.count;
  if (s.key.startsWith("sr"))
    s = { ...s, rate: true, values: success(singles(currentGroup()), s.scale) };
  const controls =
    seriesControls(section, entriesOf(section), id, report.readOnly) +
    (temporary ? `<small>${t("单次预览", "Single preview")}</small>` : "");
  let rhs = "";
  if (section === "trend") {
    const ranges = [
      [0, t("全部", "All")],
      ...[500, 100].filter((v) => count > v).map((v) => [v, t("近 ", "Last ") + v]),
    ];
    if (!ranges.some(([v]) => v === range)) range = 0;
    if (!temporary) rhs = optionsRow(ranges, range, "range");
  } else if (section === "pb")
    rhs = `<small>${Number(s.rows.length)}${t(" 次刷新 PB", " personal bests")}</small>`;
  else
    rhs =
      "<small>" +
      num(s.bins.reduce((a, [, b]) => a + b, 0)) +
      t(" 个有效成绩", " valid scores") +
      "</small>";
  let body = `<div class="sides toolbar">${controls}${rhs}</div>`;
  if (backNote)
    body += `<button class="textbtn" data-act="backNotes">${icon("left")}${t("返回注释", "Back to comments")} #${num(backNote)}</button>`;
  const insufficient = count < s.scale;
  const valid = s.values?.some((v) => v != null) || s.bins?.length || s.rows?.length;
  if (!valid) {
    const windows = num(count - s.scale + 1);
    const msg = insufficient
      ? t(
          `记录不足，还需 ${num(s.scale - count)} 次才有首个完整窗口。`,
          `Need ${num(s.scale - count)} more solves for the first window.`,
        )
      : s.scale === 1
        ? t("所有单次均为 DNF。", "All solves are DNF.")
        : s.key.startsWith("ao")
          ? t(
              `共 ${windows} 个完整窗口，均因 DNF 过多无成绩。`,
              `All ${windows} windows exceed the DNF limit.`,
            )
          : t(`共 ${windows} 个完整窗口，均含 DNF。`, `All ${windows} windows contain DNF.`);
    const single = all.findIndex((item) => item.key === "single");
    $("panel").innerHTML =
      body +
      empty(msg) +
      (insufficient && single >= 0
        ? `<button data-act="choose" data-id="${single}">${t("查看单次", "View singles")}</button>`
        : `<button data-act="info">${t("分析详情", "Analysis details")}</button>`);
    return;
  }
  if (section === "trend" && range && !s.values.slice(-range).some((v) => v != null)) {
    $("panel").innerHTML =
      body +
      empty(
        t(
          `近 ${range} 次没有有效成绩，全部范围仍有数据。`,
          `No valid scores in the last ${range} solves. Earlier results are available.`,
        ),
      ) +
      `<button data-act="range" data-id="0">${t("查看全部", "Show all")}</button>`;
    return;
  }
  if (section === "group" && (s.bins.at(-1)[0] - s.bins[0][0]) / s.step >= 1620) {
    $("panel").innerHTML =
      body +
      empty(
        t(
          "分段过密，请增大间隔或选择自动间隔。",
          "Too many bins. Increase the interval or use automatic spacing.",
        ),
      );
    return;
  }
  if (section === "group" && !s.quartiles)
    s.quartiles = legacyQuartiles(currentGroup(), s, report.dnf);
  const trend = section === "trend",
    pb = section === "pb";
  if (pb && s.rows.length === 1) {
    $("panel").innerHTML = `${body}<div class="list">${records(s.rows, s)}</div>`;
    return;
  }
  const cap = trend
    ? `${t("最新", "Latest")} <strong>${s.rate ? `${s.values.at(-1).toFixed(1)}%` : fmt(s.values.at(-1))}</strong>`
    : pb
      ? t("首次", "First") +
        " <strong>" +
        fmt(s.rows[0].value) +
        "</strong>　" +
        t("当前", "Current") +
        " <strong>" +
        fmt(s.rows.at(-1).value) +
        "</strong>"
      : `${t("分段间隔", "Interval")} <strong>${Number(s.step)} ms</strong>`;
  const axis =
    section === "group"
      ? t("次数 / 用时（秒）", "Frequency / time (s)")
      : s.rate
        ? t("成功率 / 复原序号", "Success / solve number")
        : t("用时（秒） / 复原序号", "Time (s) / solve number");
  body += `<div class="caption"><span><span class="dot">●</span>　${cap}</span><span>${axis}</span></div>`;
  if (trend && rhs) body = `<div class="trendHead">${body}</div>`;
  const gap = s.rate
    ? t(
        "成功率含 OK 和 +2，分母含 DNF。",
        "OK and +2 count as successes. All attempts count toward the window.",
      )
    : trend
      ? t(
          "断开处表示 DNF 或记录不足。选择缺失的平均成绩可查看窗口明细。",
          "Gaps indicate DNF or insufficient data. Click a missing average to inspect its window.",
        )
      : pb
        ? t(
            "选点后查看明细，或按 Enter 展开对应 PB。",
            "Select a point for details or press Enter to open the PB record.",
          )
        : t(
            "区间左闭右开。竖线按有效成绩数量划分四等份，悬停或轻触可查看分位成绩。",
            "Bins include the lower bound only. Lines divide valid results into quarters. Hover or tap for percentile times.",
          );
  body += `<div class="chart">
    <canvas id="canvas" aria-describedby="chartHelp" tabindex="0" aria-label="${safe(s.key)} ${axis}"></canvas>
    <div class="tip" hidden id="tip"></div>
  </div>
  ${section === "group" ? `<div class="series" id="quartiles">${[25, 50, 75].map((percent, i) => `<button type="button" aria-pressed="false">P${percent} <b class="num">${fmt(s.quartiles?.[i])}</b></button>`).join("")}</div>` : ""}
  <div id="cursor" hidden class="series"></div><span id="reading" class="sr" role="status" aria-atomic="true"></span><p class="legend" id="chartHelp">${trend && rhs ? `<span class="mobileAxis">${axis} · </span>` : ""}${gap} ${t("方向键逐点查看，Home / End 跳到首尾。", "Use arrows to step and Home / End to jump.")}</p>`;
  if (pb)
    body += `<div class="sides grouphead">
    <h3>${t("个人最佳记录", "Personal bests")}</h3><small>${t("最近优先", "Newest first")}</small>
  </div><div class="list">${records(s.rows.slice().reverse(), s)}</div>`;
  $("panel").innerHTML = body;
  activeChart = { s, range: trend ? range : 0, axis };
  drawChart = () => plot(s, currentGroup(), range, showWindow);
  drawChart();
}
function showWindow(first, last) {
  showSolves(
    t("窗口明细", "Window details"),
    Array.from({ length: last - first + 1 }, (_, i) => first + i),
  );
}
function showSolves(title, indices) {
  const group = currentGroup();
  const read = solveReader(group);
  const lines = [];
  for (const i of indices) {
    const { number, miss, time, plus } = read(i + 1);
    const state = miss ? "DNF" : fmt(time) + (plus ? " +2" : "");
    lines.push(`#${num(number)} · ${short(group.dates?.[i], true)} · ${state}`);
  }
  modal(title, `<p class="num">${lines.join("<br>")}</p>`);
}

function noSolves(key) {
  const msg = t("此范围内没有记录。", "No solves in this period.");
  if (!key.includes("-")) return msg;
  if (currentGroup().from == null)
    return t("本组没有带日期的记录。", "No dated solves in this session.");
  const [start, end = start] = key.split(",").map(Date.parse);
  let nearest = 0,
    distance = Infinity;
  const dates = currentGroup().dates;
  for (const [i, stamp] of dates.entries()) {
    if (stamp == null) continue;
    const time = Date.parse(short(stamp).replaceAll(".", "-"));
    const diff = Math.max(start - time, time - end, 0);
    if (diff < distance) {
      distance = diff;
      nearest = i;
    }
  }
  return (
    msg +
    `<button class="textbtn" data-act="day" data-id="${nearest}">${t("最近练习日", "Nearest practice day")} · ${short(dates[nearest])}</button>`
  );
}
function recent(sections) {
  const entries = entriesOf("recent");
  const move = t(
    "拖动排序，也可使用上下方向键",
    "Drag to reorder or use the up and down arrow keys",
  );
  const rows = sections.map(({ summary, incomplete, period }, i) => {
    const item = entries[i];
    const label = seriesName(item, "recent"),
      count = summary?.count || 0;
    const content = incomplete
      ? t(
          "旧报告缺少单次或罚时数据，请重新分析。",
          "Reanalyze to recover missing solve or penalty data.",
        )
      : summary
        ? metrics(summary)
        : `<p>${noSolves(item.key)}</p>`;
    const shortfall = Number(item.key) > count;
    const open = expanded.has(item.key);
    const periodLabel = period
      ? `${isoDay(period.start)} – ${isoDay(period.end)} · ${t("练习 ", "Active ")}${period.days}${t(" 天", " days")} · `
      : "";
    const total = incomplete
      ? "—"
      : periodLabel +
        (shortfall ? t("本组仅 ", "Only ") : "") +
        num(count) +
        t(" 条记录", " records");
    return `<section class="range${item.scope ? " scoped" : ""}" data-index="${i}">
      <div class="rangeTitle">
        <div class="row rangeLabel"><h3>${safe(label)}</h3><small>${total}</small></div>
        <div class="row rangeActions">
          <button class="textbtn" data-act="edit" data-kind="recent" data-id="${i}">${icon("edit")}${t("编辑", "Edit")}</button>
          <button class="textbtn" data-act="adjacent" data-id="${i}" aria-controls="adjacent-${i}" aria-expanded="${open}">${t("对比上一段", "Compare previous")}${icon("down")}</button>
        </div>
        ${sections.length > 1 ? `<button class="icon grip" aria-label="${safe(label)} · ${move}" title="${move}">${icon("grip")}</button>` : ""}
      </div>
      <div class="adjacent" id="adjacent-${i}" ${open ? "" : "hidden"}>${open ? comparison(item.key, i) : ""}</div>${content}</section>`;
  });
  $("panel").innerHTML =
    `<div class="toolbar"><button class="control add" data-act="add" data-kind="recent">${icon("plus")}${t("新增口径", "Add range")}</button></div>${rows.join("") || empty(report.readOnly ? t("没有可用的近期条目。", "No recent ranges available.") : t("点击 ＋ 添加口径。", "Click + to add a range."))}`;
}
// A missing demo scramble is fetched only when its row is actually expanded.
document.addEventListener(
  "toggle",
  (event) => {
    const details = event.target;
    if (!details.open || !details.matches("details")) return;
    const slot = details.querySelector("code[data-solve]");
    if (slot && !slot.hasChildNodes()) revealScramble(slot, report.sourceId, currentGroup());
  },
  true,
);

function records(rows, pbs = null) {
  return rows
    .map((r) => {
      const deferred = r.scr === null;
      const timing = r.state === "DNF" ? "DNF" : fmt(r.t) + (r.state === "+2" ? " +" : "");
      return `<details${pbs ? ` data-pb="${Number(r.i)}"` : ""}>
        <summary>
          <small class="num">#${num(r.i)}</small><b class="num">${pbs ? fmt(r.value) : timing}</b>
          <span class="clip">${safe(r.msg || (deferred ? t("展开查看打乱", "Expand for scramble") : r.scr) || "—")}</span><time>${short(r.at)}</time>${icon("down")}
        </summary>
        <dl class="desc">
          <dt>${t("时间", "Date")}</dt><dd>${short(r.at, true)}</dd>
          <dt>${t("单次", "Single")}</dt><dd>${fmt(r.t)} · ${safe(r.state)}</dd>
          <dt>${t("打乱", "Scramble")}</dt><dd>${deferred ? `<code data-solve="${Number(r.i)}"></code>` : `<code>${safe(r.scr || "—")}</code>`}</dd>
          ${r.msg ? `<dt>${t("注释", "Note")}</dt><dd>${safe(r.msg)}</dd>` : ""}
        </dl>
        ${!pbs && singles(currentGroup()) ? `<button class="textbtn" data-act="noteLocate" data-id="${Number(r.i)}">${t("在趋势中定位", "Locate in Trends")}</button>` : ""}
        ${pbs?.scale > 1 ? `<button class="textbtn" data-act="window" data-id="${Number(r.i)}">${t(`查看这 ${pbs.scale} 次`, `View ${pbs.scale} solves`)}</button>` : ""}
      </details>`;
    })
    .join("");
}
function notes(rows) {
  if (!rows.length) {
    $("panel").innerHTML = empty(t("这个分组还没有注释。", "No comments in this session."));
    return;
  }
  const filters = [
    ["", t("有注释的记录", "Commented solves")],
    ["Ok", "OK"],
    ["+2", "+2"],
    ["DNF", "DNF"],
  ];
  $("panel").innerHTML = `<div class="sides toolbar">
      <input type="search" class="noteSearch" id="searchNotes" placeholder="${t("搜索注释或打乱", "Search comments or scrambles")}">
      ${optionsRow(filters, noteState, "noteFilter")}
      <small id="results" aria-live="polite"></small>
    </div><div id="notes"></div><div id="pageStatus" class="sr" role="status" aria-atomic="true"></div>`;
  const input = $("searchNotes");
  input.value = query;
  function filter() {
    const keyword = query.toLowerCase();
    const visible = rows
      .filter(
        (r) =>
          (!noteState || r.state === noteState) &&
          `${r.msg ?? ""} ${r.scr ?? ""}`.toLowerCase().includes(keyword),
      )
      .reverse();
    const pages = Math.ceil(visible.length / 15);
    page = Math.max(0, Math.min(page, pages - 1));
    $("results").textContent = num(visible.length) + t(" 条注释", " comments");
    $("notes").innerHTML = !visible.length
      ? empty(t("没有匹配的记录。", "No matches."))
      : records(visible.slice(page * 15, page * 15 + 15)) +
        (pages > 1
          ? `<div class="pager row">
            <button class="icon" data-id="-1" ${page ? "" : "disabled"} aria-label="${t("上一页", "Previous page")}">${icon("left")}</button>
            <span class="num">${page + 1} / ${pages}</span>
            <button class="icon" data-id="1" ${page >= pages - 1 ? "disabled" : ""} aria-label="${t("下一页", "Next page")}">${icon("right")}</button>
          </div>`
          : "");
    $("pageStatus").textContent =
      pages > 1 ? t(`第 ${page + 1} 页，共 ${pages} 页`, `Page ${page + 1} of ${pages}`) : "";
  }
  $("notes").onclick = (event) => {
    const button = event.target.closest(".pager button");
    if (!button || button.disabled) return;
    page += Number(button.dataset.id);
    filter();
    $("notes").querySelector("summary").focus({ preventScroll: true });
    $("nav").scrollIntoView({ block: "start" });
  };
  input.oninput = () => {
    query = input.value;
    page = 0;
    filter();
  };
  filter();
}

export function jump(i) {
  expanded.clear();
  groupIndex = (i + report.groups.length) % report.groups.length;
  backNote = null;
  query = noteState = "";
  page = 0;
  $("modal").close();
  render();
  window.scrollTo(0, 0);
}

export function viewAction(action, v) {
  if (!report) return;
  switch (action) {
    case "adjacent": {
      const box = $(`adjacent-${v}`),
        key = entriesOf("recent")[+v].key;
      box.hidden = !box.hidden;
      box.previousElementSibling
        .querySelector("[data-act=adjacent]")
        .setAttribute("aria-expanded", !box.hidden);
      if (box.hidden) expanded.delete(key);
      else {
        expanded.add(key);
        box.innerHTML = comparison(key, +v);
      }
      break;
    }
    case "window":
      openWindow(+v);
      break;
    case "noteFilter":
      noteState = v;
      page = 0;
      panel();
      document.querySelector("[data-act=noteFilter].selected").focus({ preventScroll: true });
      break;
    case "backNotes": {
      section = "notes";
      const number = backNote;
      backNote = null;
      panel();
      const button = $("notes").querySelector(`[data-act=noteLocate][data-id="${number}"]`);
      if (button) {
        button.closest("details").open = true;
        button.focus();
      }
      break;
    }
    case "noteLocate":
    case "locate": {
      $("modal").close();
      const key = action === "locate" ? activePB().key : "single";
      if (action === "noteLocate") backNote = +v;
      const trends = sectionsOf("trend");
      const target = trends.find((s) => s.key === key) ?? trends.find((s) => s.key === "single");
      section = "trend";
      range = 0;
      choice.trend = target?.uid;
      panel(!target);
      const canvas = $("canvas");
      if (canvas) {
        canvas.focus();
        canvas.pin(+v - 1);
      } else if (backNote) document.querySelector("[data-act=backNotes]").focus();
      break;
    }
    case "day": {
      const dates = currentGroup().dates;
      const day = short(dates[+v]);
      const indices = [];
      for (const [i, stamp] of dates.entries()) if (short(stamp) === day) indices.push(i);
      showSolves(day, indices);
      break;
    }
    case "prev":
      jump(groupIndex - 1);
      break;
    case "next":
      jump(groupIndex + 1);
      break;
    case "jump":
      jump(+v);
      break;

    case "tab":
      if (v === "notes" && backNote) return viewAction("backNotes");
      backNote = null;
      section = v;
      page = 0;
      query = noteState = "";
      panel();
      break;
    case "choose": {
      const items = sectionsOf(section);
      choice[section] = items[+v].uid;
      panel();
      $("panel").querySelector(".stats .selected").focus({ preventScroll: true });
      break;
    }
    case "range":
      range = +v;
      panel();
      $("panel").querySelector("[data-act=range].selected")?.focus({ preventScroll: true });
      break;
  }
}

document.addEventListener("pointerdown", (e) => {
  if (
    !$("cursor")?.hidden &&
    !e.target.closest("#canvas,#cursor,#quartiles,[data-act=export]") &&
    !$("modal").open
  )
    $("canvas")?.dismiss?.();
});
let raf;
window.addEventListener("resize", () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    revealTabs();
    drawChart?.();
  });
});

function comparison(key, index) {
  const result = adjacent(currentGroup(), key, report.dnf);
  if (!result || (report.zone && report.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone))
    return t("请重新分析以获取本地单次数据。", "Reanalyze to load local solve data.");
  if (result.overlap) {
    const reason = t(
      "两段会重叠，请改用 50% 以内的比例或固定次数。",
      "These periods overlap. Use 50% or less, or a fixed solve count.",
    );
    return report.readOnly
      ? reason
      : reason +
          ` <button class="textbtn" data-act="edit" data-kind="recent" data-id="${index}">${t("编辑", "Edit")}</button>`;
  }
  if (result.missing)
    return t(
      `还差 ${num(result.missing)} 次才可对比。`,
      `Need ${num(result.missing)} more solves to compare.`,
    );
  const { previous: a, current: b } = result;
  const none = t("无练习记录", "No practice records");
  if (!a || !b) return `${!b ? t("本段", "Current") : t("上一段", "Previous")} · ${none}`;
  const span = (r) => {
    const numbers = `#${num(r.first)}–${num(r.last)}`;
    if (!r.days) return numbers;
    const dates = r.from === r.to ? isoDay(r.from) : `${isoDay(r.from)} – ${isoDay(r.to)}`;
    return r.last - r.first + 1 === r.total
      ? `${numbers} · ${dates}`
      : `${dates} · ${num(r.total)}${t(" 条记录", " solves")}`;
  };
  const signed = (x, f = String) => (x > 0 ? "+" : x < 0 ? "−" : "") + f(Math.abs(x));
  const pct = (r) => (100 * r.sub) / r.total;
  const rows = [
    [t("练习天数", "Days"), (r) => r.days, signed(b.days - a.days)],
    [t("有效 / 总数", "Valid / all"), (r) => `${r.count} / ${r.total}`, signed(b.count - a.count)],
    ...[
      ["mean", report.dnf ? t("平均含 DNF", "Mean incl. DNF") : t("有效平均", "Valid mean")],
      ["median", t("中位数", "Median")],
      ["p90", "P90"],
    ].map(([k, label]) => [
      label,
      (r) => fmt(r[k]),
      a[k] == null || b[k] == null ? "—" : signed(b[k] - a[k], fmt),
    ]),
    [
      "Sub 15",
      (r) => `${r.sub} / ${r.total} (${pct(r).toFixed(1)}%)`,
      signed(pct(b) - pct(a), (n) => n.toFixed(1)) + t(" 个百分点", " pp"),
    ],
  ];
  const prev = t("上一段", "Previous"),
    now = t("本段", "Current");
  if (!a.days || !b.days) rows.shift();
  return `<p>${prev} · ${span(a)}<br>${now} · ${span(b)}</p><table><thead><tr><th></th><th>${prev}</th><th>${now}</th><th>${t("变化", "Change")}</th></tr></thead><tbody>${rows.map(([label, value, delta]) => `<tr><th>${label}</th><td>${value(a)}</td><td>${value(b)}</td><td>${delta}</td></tr>`).join("")}</tbody></table><p>${t("用时越低越快。中位数和 P90 只计成功单次，Sub 15 以全部尝试为分母。", "Lower times are faster. Median and P90 use valid solves. Sub 15 uses all attempts.")}</p>`;
}
function activePB() {
  const items = sectionsOf("pb");
  return items[selectedIndex(items, choice.pb)];
}
function openWindow(end) {
  const stat = activePB(),
    group = currentGroup();
  const index = stat.rows.findIndex((r) => r.i === end);
  const pb = stat.rows[index],
    prev = stat.rows[index - 1];
  const change = prev
    ? `${t("上次 ", "Previous ")}${fmt(prev.value)} · ${t("快了 ", "Improved by ") + fmt(prev.value - pb.value)} s`
    : t("首次 PB", "First PB");
  const rows = pbWindow(group, end, stat, report.dnf);
  const body = rows
    .map((r) => {
      const trim =
        r.trim < 0
          ? t("去掉最快", "Fastest trimmed")
          : r.trim
            ? t("去掉最慢", "Slowest trimmed")
            : "";
      return `<div class="solve"><span>#${num(r.number)}</span><b>${fmt(r.time)}${r.miss ? " DNF" : r.plus ? " +2" : ""}</b><span>${trim}</span></div>`;
    })
    .join("");
  modal(
    `${stat.key} PB · ${fmt(pb.value)}`,
    `<p>${change}</p>${body}${group.failed ? "" : `<p>${t("旧报告可能缺少罚时信息，重新分析可补齐。", "Analyze again for missing penalty information in this older report.")}</p>`}
 <div class="row windowActions">
 ${singles(group)?.some((v) => v != null) || sectionsOf("trend").some((s) => s.key === stat.key) ? `<button class="textbtn" data-act="locate" data-id="${end}">${t("在趋势中定位", "Locate in Trends")}</button>` : ""}
 <button class="textbtn" data-act="moves" data-id="${end}">${t("查看打乱", "Scrambles")}</button></div>`,
  );
}
