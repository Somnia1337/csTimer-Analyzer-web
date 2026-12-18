import { plot } from "./charts.js";
import { dictionary, t } from "./locale.js";
import { seriesControls, seriesName } from "./series.js";
import { $, btn, fmt, icon, num, optionsRow, pad, safe, short } from "./ui-manager.js";

export let report,
  filename,
  groupIndex = 0;
let loading = true,
  legacy,
  section = "trend",
  query = "",
  page = 0,
  range = 0,
  choice = {},
  drawChart;
const currentGroup = () => report.groups[groupIndex],
  sectionsOf = (k) => currentGroup().sections.filter((s) => s.kind === k);
export const total = () => report.groups.reduce((a, b) => a + b.summary.count, 0);

export function show(data, label, reset = true, added) {
  report = data;
  legacy = null;
  filename = label;
  groupIndex = reset ? 0 : Math.min(groupIndex, data.groups.length - 1);
  if (reset) {
    section = "trend";
    choice = {};
    query = "";
    page = range = 0;
  }
  if (added) {
    section = added;
    choice[added] = data.config[added].length - 1;
  }
  render();
}

export function removeSeries(kind, index) {
  const current = Number(document.querySelector('[data-act="choose"].selected')?.dataset.id);
  const entries = report.config[kind];
  entries.splice(index, 1);
  for (const group of report.groups) {
    const target = group.sections.filter((s) => s.kind === kind)[index];
    group.sections = group.sections.filter((s) => s !== target);
  }
  choice[kind] = Math.max(0, Math.min(entries.length - 1, current - (index < current ? 1 : 0)));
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
    ? `<button data-act="info">${icon("list")}${t("分析详情", "Analysis details")} · ${Number(report.time)} ms</button>`
    : "";
  main.innerHTML = `
  <header>
    <div class="brand">
      ${icon("cube")}${dictionary.title}
      <small title="${safe(main.dataset.history)}">${safe(main.dataset.version)}</small>
    </div>
    <div class="tool">
      ${btn("import", "load", t("导入文件", "Import"), true)}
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
  return `<dl class="metrics">${body}</dl><div class="states">${states}${report.dnf ? `<span class="accent">${t("平均含 DNF", "DNF included")}</span>` : ""}</div>`;
}
function dateRange(a) {
  const day = (s) => {
    const d = new Date(s * 1000);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  };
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

export function render() {
  drawChart = null;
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
    <summary>${t("查看分析提示", "View diagnostics")} (${report.errors.length})</summary>${safe(report.errors.join("\n"))}</details>`
    : "";
  shell(`
    <div class="context row">
      <button id="file2-label" data-act="import">${icon("file")}${safe(filename)}</button>
      <span><button data-act="groups">${count}${t(" 个分组", " sessions")} · ${num(total())}${t(" 次复原", " solves")}${icon("list")}</button></span>
    </div>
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
    ${diagnostics}
    ${report.show ? metrics(group.summary) : ""}
    <nav id="nav"></nav><section id="panel"></section>`);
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
  panel();
}
function empty(msg) {
  return `<div class="empty">${icon(section || "file")}${safe(msg)}</div>`;
}
function panel() {
  drawChart = null;
  document.querySelectorAll("#nav button").forEach((b) => {
    b.classList.toggle("selected", b.dataset.id === section);
    b.setAttribute("aria-pressed", b.dataset.id === section);
  });
  const all = sectionsOf(section);
  if (section === "notes") return notes(all[0]?.rows ?? []);
  if (!all.length) {
    $("panel").innerHTML =
      `<div class="sides toolbar">${seriesControls(section, [], -1)}</div>` +
      empty(t("点击 ＋ 添加统计口径。", "Click + to add a statistic."));
    return;
  }
  let id =
    choice[section] ??
    (section === "trend"
      ? Math.max(
          0,
          all.findIndex((q) => q.key === "ao100" && q.values.some((v) => v != null)),
        )
      : 0);
  if (!all[id]) id = 0;
  const s = all[id],
    count = currentGroup().summary.count;
  const controls = seriesControls(section, report.config[section], id);
  if (section === "recent") return recent(all, controls, id);
  let rhs = "";
  if (section === "trend") {
    const ranges = [
      [0, t("全部", "All")],
      ...[500, 100].filter((v) => count > v).map((v) => [v, t("近 ", "Last ") + v]),
    ];
    if (!ranges.some(([v]) => v === range)) range = 0;
    rhs = optionsRow(ranges, range, "range");
  } else if (section === "pb")
    rhs = `<small>${Number(s.rows.length)}${t(" 次刷新 PB", " personal bests")}</small>`;
  else
    rhs =
      "<small>" +
      num(s.bins.reduce((a, [, b]) => a + b, 0)) +
      t(" 个有效成绩", " valid scores") +
      "</small>";
  let body = `<div class="sides toolbar">${controls}${rhs}</div>`;
  const insufficient = count < s.scale;
  const valid = s.values?.some((v) => v != null) || s.bins?.length || s.rows?.length;
  if (!valid) {
    $("panel").innerHTML =
      body +
      empty(
        insufficient
          ? t("记录不足，至少需要 ", "At least ") +
              Number(s.scale) +
              t(" 次复原。", " solves needed.")
          : t("此指标没有有效成绩。", "No valid scores for this statistic."),
      );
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
  const trend = section === "trend",
    pb = section === "pb";
  if (pb && s.rows.length === 1) {
    $("panel").innerHTML = `${body}<div class="list">${records(s.rows, true)}</div>`;
    return;
  }
  const cap = trend
    ? `${t("最新", "Latest")} <strong>${fmt(s.values.at(-1))}</strong>`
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
      : t("用时（秒） / 复原序号", "Time (s) / solve number");
  body += `<div class="caption"><span><span class="dot">●</span>　${cap}</span><span>${axis}</span></div>`;
  const gap = trend
    ? t("断开处表示 DNF 或记录不足。", "Gaps indicate DNF or insufficient data.")
    : pb
      ? t("展开记录可查看打乱与注释。", "Expand a record to see details.")
      : t("每个区间包含左端点，不包含右端点。", "Each interval includes its lower bound only.");
  body += `<div class="chart">
    <canvas id="canvas" tabindex="0" aria-label="${safe(s.key)} ${axis}"></canvas>
    <div class="tip" hidden id="tip"></div>
  </div><p class="legend">${gap}</p>`;
  if (pb)
    body += `<div class="sides grouphead">
    <h3>${t("个人最佳记录", "Personal bests")}</h3><small>${t("最近优先", "Newest first")}</small>
  </div><div class="list">${records(s.rows.slice().reverse(), true)}</div>`;
  $("panel").innerHTML = body;
  drawChart = () => plot(s, currentGroup(), range);
  drawChart();
}
function recent(sections, controls, selected) {
  // Keep the other summaries visible for comparison, with the selected range first.
  const rows = sections.map(({ summary }, i) => {
    const label = seriesName(report.config.recent[i], "recent");
    const content = summary
      ? metrics(summary)
      : `<p>${t("此范围内没有记录。", "No solves in this period.")}</p>`;
    return `<section class="range"><div class="sides"><h3>${safe(label)}</h3>
      <small>${num(summary?.count || 0)}${t(" 条记录", " records")}</small></div>${content}</section>`;
  });
  const [first] = rows.splice(selected, 1);
  $("panel").innerHTML = `<div class="sides toolbar">${controls}</div>${first}${rows.join("")}`;
}
function records(rows, pbs = false) {
  return rows
    .map((r) => {
      const timing = r.state === "DNF" ? "DNF" : fmt(r.t) + (r.state === "+2" ? " +" : "");
      return `<details>
        <summary>
          <small class="num">#${num(r.i)}</small><b class="num">${pbs ? fmt(r.value) : timing}</b>
          <span class="clip">${safe(r.msg || r.scr || "—")}</span><time>${short(r.at)}</time>${icon("down")}
        </summary>
        <dl class="desc">
          <dt>${t("时间", "Date")}</dt><dd>${short(r.at, true)}</dd>
          <dt>${t("单次", "Single")}</dt><dd>${fmt(r.t)} · ${safe(r.state)}</dd>
          <dt>${t("打乱", "Scramble")}</dt><dd><code>${safe(r.scr || "—")}</code></dd>
          ${r.msg ? `<dt>${t("注释", "Note")}</dt><dd>${safe(r.msg)}</dd>` : ""}
        </dl>
      </details>`;
    })
    .join("");
}
function notes(rows) {
  if (!rows.length) {
    $("panel").innerHTML = empty(t("这个分组还没有注释。", "No comments in this session."));
    return;
  }
  $("panel").innerHTML =
    '<div class="sides toolbar"><input type="search" class="noteSearch" id="searchNotes" placeholder="' +
    t("搜索注释或打乱", "Search comments or scrambles") +
    '"><small id="results"></small></div><div id="notes"></div>';
  const input = $("searchNotes");
  input.value = query;
  function filter() {
    const visible = rows
      .filter((r) => `${r.msg} ${r.scr}`.toLowerCase().includes(query.toLowerCase()))
      .reverse();
    const pages = Math.ceil(visible.length / 15);
    $("results").textContent = num(visible.length) + t(" 条注释", " comments");
    $("notes").innerHTML = !visible.length
      ? empty(t("没有匹配的记录。", "No matches."))
      : records(visible.slice(page * 15, page * 15 + 15)) +
        (pages > 1
          ? '<div class="pager row"><button class="icon" data-act="more" data-id="-1" ' +
            (!page ? "disabled" : "") +
            ' aria-label="Previous">' +
            icon("left") +
            '</button><span class="num">' +
            (page + 1) +
            " / " +
            pages +
            '</span><button class="icon" data-act="more" data-id="1" ' +
            (page >= pages - 1 ? "disabled" : "") +
            ' aria-label="Next">' +
            icon("right") +
            "</button></div>"
          : "");
  }
  input.oninput = () => {
    query = input.value;
    page = 0;
    filter();
  };
  filter();
}

export function jump(i) {
  groupIndex = (i + report.groups.length) % report.groups.length;
  query = "";
  page = 0;
  $("modal").close();
  render();
  window.scrollTo(0, 0);
}

export function viewAction(action, v) {
  if (!report) return;
  switch (action) {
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
      section = v;
      page = 0;
      query = "";
      panel();
      break;
    case "choose":
      choice[section] = +v;
      panel();
      break;
    case "range":
      range = +v;
      panel();
      break;
    case "more":
      page += +v;
      panel();
      $("nav").scrollIntoView({ block: "start" });
      break;
  }
}

let raf;
window.addEventListener("resize", () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => drawChart?.());
});
