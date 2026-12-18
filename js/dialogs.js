import { t } from "./locale.js";
import { filename, groupIndex, importControls, report, total } from "./scripts.js";
import { seriesName } from "./series.js";
import { $, btn, fmt, icon, num, pad, safe, short } from "./ui-manager.js";
export const dlg = $("modal");
export function modal(title, body, wide = false) {
  dlg.className = wide ? "wide" : "";
  dlg.innerHTML = `<div class="head sides">
    <h2 id="dialogTitle">${safe(title)}</h2>${btn("close", "close", t("关闭", "Close"))}
  </div><div class="inner">${body}<p class="warning" id="modalError" role="alert"></p></div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
dlg.addEventListener("click", (e) => {
  if (
    e.target === dlg &&
    !(
      e.clientX >= dlg.getBoundingClientRect().left &&
      e.clientX <= dlg.getBoundingClientRect().right &&
      e.clientY >= dlg.getBoundingClientRect().top &&
      e.clientY <= dlg.getBoundingClientRect().bottom
    )
  )
    dlg.close();
});
export function groups() {
  modal(
    `${t("选择分组", "Sessions")} · ${report.groups.length}`,
    '<input type="search" id="search" placeholder="' +
      t("搜索名称或分组编号", "Search name or number") +
      '"><div class="cols"><span>' +
      num(total()) +
      t(" 次复原", " solves") +
      "</span><span>" +
      t("最快单次", "Best time") +
      '</span></div><div class="choices" id="choices"></div>',
  );
  dlg.classList.add("session-dialog");
  function list() {
    const q = $("search").value.trim().toLowerCase();
    $("choices").innerHTML =
      report.groups
        .map((a, i) => {
          if (
            q.startsWith("#")
              ? String(a.rank) !== q.slice(1)
              : !(a.name.toLowerCase().includes(q) || String(a.rank).includes(q))
          )
            return "";
          return `<button data-act="jump" data-id="${i}" class="choice ${i === groupIndex ? "selected" : ""}">
            <small class="num">${pad(a.rank)}</small><span class="grow">${safe(a.name)}</span>
            <small>${num(a.summary.count)}${t(" 次", " solves")}</small>
            <span class="num">${fmt(a.summary.best)}</span>
          </button>`;
        })
        .join("") || `<p>${t("没有匹配的分组", "No matching sessions")}</p>`;
  }
  list();
  $("search").oninput = list;
  $("search").onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") $("choices").querySelector("button")?.click();
  };
  if (innerWidth > 600) $("search").focus();
}
function slider(id, label, min, max, step, value, presets) {
  const format = (n) => (id === "percent" ? `${n}%` : step === 1 ? String(n) : n.toFixed(1));
  return `<div class="slider" id="${id}Row">
    <div class="sides"><label for="${id}">${label}</label><output class="num" for="${id}" id="${id}Value"></output></div>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}">
    <div class="presets">${presets.map((n) => `<button type="button" class="num" data-preset="${n}">${format(n)}</button>`).join("")}</div>
  </div>`;
}

function chartFields(kind, items) {
  const histogram = kind === "group";
  const scales = [5, 12, 50, 100, 200];
  const intervals = [0.2, 0.5, 1, 2, 5, 10];
  const scale = scales.find((n) => !items.some((item) => item.key === `ao${n}`)) ?? 5;
  const seconds =
    [0.5, 1, 0.2, 2, 5, 10].find(
      (n) => !items.some((item) => item.key === "single" && item.interval === n * 1000),
    ) ?? 0.5;
  const title = {
    trend: t("新增趋势口径", "Add trend"),
    pb: t("新增 PB 口径", "Add PB statistic"),
    group: t("新增分布口径", "Add distribution"),
  }[kind];
  const explanations = [
    [
      t("单次", "Single"),
      t("每次复原的成绩，含 +2 罚时。", "Each solve, including any +2 penalty."),
    ],
    [
      "ao",
      t(
        "连续 N 次复原，去掉最快和最慢的各 5%（向上取整），再求平均。",
        "Average of N consecutive solves after trimming the fastest and slowest 5% each, rounded up.",
      ),
    ],
    [
      "mo",
      t(
        "连续 N 次复原的算术平均，不去掉任何成绩。",
        "Mean of N consecutive solves without trimming.",
      ),
    ],
  ];
  if (histogram)
    explanations.push(
      [
        t("间隔", "Interval"),
        t(
          "每根柱子对应的用时范围。例如 0.5 秒会把 10.0 秒至不足 10.5 秒的成绩计入同一柱。",
          "The width of each bin. At 0.5 s, one bin covers 10.0 s up to, but excluding, 10.5 s.",
        ),
      ],
      [
        t("自动", "Auto"),
        t(
          "根据每个分组的成绩范围选择间隔，使分布接近 24 段。",
          "Choose a width for each session to produce about 24 bins.",
        ),
      ],
    );
  return {
    title,
    explanations,
    types: [
      ["single", t("单次", "Single")],
      ["ao", "ao"],
      ["mo", "mo"],
    ],
    initial: items.some((item) => item.key === "single") && !histogram ? "ao" : "single",
    fields: `${slider("scale", t("复原次数", "Window size"), 1, 200, 1, scale, scales)}
   ${
     histogram
       ? `<label class="toggle"><input type="checkbox" id="auto">${t("自动间隔", "Automatic interval")}</label>
    ${slider("interval", t("间隔时间（秒）", "Interval (seconds)"), 0.1, 10, 0.1, seconds, intervals)}`
       : ""
   }`,
    read(type) {
      $("scaleRow").hidden = type === "single";
      const n = $("scale").valueAsNumber;
      const key = type === "single" || n === 1 ? "single" : type + n;
      const item = { key };
      if (histogram) {
        $("interval").disabled = $("auto").checked;
        item.interval = $("auto").checked ? 0 : Math.round($("interval").valueAsNumber * 1000);
      }
      if (key === "ao2")
        return {
          error: t(
            "ao2 无效，请改用 mo2 或选择至少 3 次。",
            "Invalid ao2. Use mo2 or choose at least 3 solves.",
          ),
        };
      return { item, alias: n === 1 && type !== "single" };
    },
  };
}

function recentFields(items) {
  const group = report.groups[groupIndex];
  const max = group.summary.count;
  const counts = [50, 100, 200, 500].filter((n) => n <= max);
  const count = counts.find((n) => !items.some((item) => item.key === String(n))) ?? max;
  const date = (stamp) => short(stamp).replaceAll(".", "-");
  const types = [
    ["count", t("按次数", "Count")],
    ["percent", t("按比例", "Percent")],
    ["date", t("按日期", "Dates")],
  ];
  return {
    title: t("新增近期口径", "Add recent range"),
    initial: "count",
    types,
    fields: `${slider("count", t("复原次数", "Solves"), 1, max, 1, count, counts)}
    ${slider("percent", t("复原比例", "Percentage of solves"), 1, 100, 1, 5, [5, 10, 20, 50])}
    <div id="dateRow">
      <div class="dateFields">
        <label>${t("开始日期", "Start date")}<input type="date" id="start" max="9999-12-31" value="${date(group.from)}"></label>
        <label>${t("结束日期", "End date")}<input type="date" id="end" max="9999-12-31" value="${date(group.to)}"></label>
      </div>
      <label class="toggle"><input type="checkbox" id="latest">${t("最新", "Latest")}</label>
    </div>`,
    explanations: [
      [
        types[0][1],
        t(
          "取每个分组最近 N 次复原。次数不足的分组取全部记录。",
          "Use the last N solves in each session, or all solves if there are fewer than N.",
        ),
      ],
      [
        types[1][1],
        t(
          "按分组总次数计算，向上取整。例如 51 次的 10% 取最近 6 次。",
          "Round up the share of each session. For example, 10% of 51 solves gives the last 6.",
        ),
      ],
      [
        types[2][1],
        t("按本地日期统计，包含开始和结束当天。", "Include both dates in your local time zone."),
      ],
      [
        t("最新", "Latest"),
        t(
          "从开始日期统计到每个分组的最后一次复原。导入新成绩后，结束日期随之更新。",
          "Include all solves from the start date through each session’s latest solve, including new imports.",
        ),
      ],
    ],
    read(type) {
      for (const [key] of types) $(`${key}Row`).hidden = key !== type;
      const latest = $("latest").checked;
      $("end").disabled = latest;
      if (type === "count") return { item: { key: $("count").value } };
      if (type === "percent") return { item: { key: `${$("percent").value}%` } };
      const start = $("start").value,
        end = $("end").value;
      if (!start || !$("start").validity.valid || (!latest && (!end || !$("end").validity.valid)))
        return { error: t("请选择有效日期。", "Choose valid dates.") };
      if (!latest && end < start)
        return { error: t("结束日期不能早于开始日期。", "End date cannot precede start date.") };
      return { item: { key: latest ? start : `${start},${end}` } };
    },
  };
}

export function addSeries(kind, needsFile, apply) {
  const items = report.config[kind];
  const { title, types, fields, explanations, initial, read } =
    kind === "recent" ? recentFields(items) : chartFields(kind, items);
  modal(
    title,
    `<form id="statForm" novalidate>
   <div class="types" role="group" aria-label="${t("统计口径", "Statistic")}">
   ${types.map(([key, label]) => `<button type="button" data-type="${key}">${label}</button>`).join("")}
   </div>
   ${fields}
   <div class="sides confirm"><span id="preview" aria-live="polite"></span>
     <button type="submit" class="primary">${needsFile ? t("选择文件并添加", "Choose file and add") : t("添加", "Add")}</button>
   </div>
   ${needsFile ? `<p>${t("刷新后需重新选择原文件，才能计算新口径。", "Select the original file again to calculate this statistic after a reload.")}</p>` : ""}
   <dl class="explain">${explanations.map(([name, text]) => `<dt>${name}</dt><dd>${text}</dd>`).join("")}</dl>
 </form>`,
  );
  const form = $("statForm");
  const submit = form.querySelector('[type="submit"]');
  let type = initial;
  let candidate;
  function update() {
    for (const button of form.querySelectorAll("[data-type]"))
      button.setAttribute("aria-pressed", button.dataset.type === type);
    const result = read(type);
    candidate = result.item;
    for (const input of form.querySelectorAll('[type="range"]')) {
      const seconds = input.id === "interval";
      const value = input.valueAsNumber;

      input.style.setProperty(
        "--fill",
        `${(100 * (value - Number(input.min))) / (input.max - input.min || 1)}%`,
      );
      $(`${input.id}Value`).value = input.disabled
        ? t("自动", "Auto")
        : seconds
          ? `${value.toFixed(1)} s`
          : input.id === "percent"
            ? `${value}%`
            : value;
      for (const button of input.parentElement.querySelectorAll("[data-preset]")) {
        button.disabled = input.disabled;
        button.setAttribute(
          "aria-pressed",
          !input.disabled && Number(button.dataset.preset) === value,
        );
      }
    }
    let error = result.error;
    if (
      candidate &&
      items.some((item) => item.key === candidate.key && item.interval === candidate.interval)
    )
      error = result.alias
        ? t("1 次等同于单次，该口径已存在。", "A window of 1 is a single solve, already added.")
        : t("已存在相同口径", "Already added");
    submit.disabled = Boolean(error);
    $("preview").classList.toggle("invalid", Boolean(error));
    $("preview").textContent = error || seriesName(candidate, kind);
  }
  form.oninput = update;
  form.onclick = (e) => {
    const button = e.target.closest("button");
    if (button?.dataset.type) type = button.dataset.type;
    else if (button?.dataset.preset)
      button.closest(".slider").querySelector("input").value = button.dataset.preset;
    else return;
    update();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!submit.disabled) apply(candidate);
  };
  update();
}

export function help() {
  modal(
    t("使用说明", "Help"),
    `<div class="help">
 <p>${t("从 csTimer 导入 .txt 文件，或使用示例数据。点击分组名搜索分组，按左右方向键切换。", "Import a csTimer .txt file or try the example. Click the session name to search or use the arrow keys to switch.")}</p>
 <p>${t("点击标签旁的 ＋ 添加统计口径。将鼠标移到标签上，点击右上角的 × 删除。更改对所有分组生效。", "Use + to add a statistic and × to remove it. Changes apply to every session.")}</p>
 <p>${t("在图表上滑动，或聚焦图表后按方向键查看数值。断开处表示 DNF 或记录不足。", "Hover, tap or use the arrow keys on a focused chart. Gaps indicate DNF or insufficient data.")}</p>
 <button data-act="readme" class="textbtn">README ${icon("right")}</button>
 <a href="https://github.com/Somnia1337/csTimer-Analyzer-web" target="_blank" rel="noopener">GitHub ${icon("arrow")}</a></div>`,
  );
}

export function info(needsFile, apply) {
  modal(
    t("分析详情", "Analysis details"),
    `<p>${safe(filename)} · ${report.groups.length}${t(" 个分组", " sessions")} · ${num(total())}${t(" 条记录", " records")}</p>
 <p>Rust / WebAssembly · ${Number(report.time)} ms</p>
 <label class="toggle"><input id="flag" type="checkbox" ${report.dnf ? "checked" : ""}>${t("计算平均时将 DNF 视为 OK", "Count DNF times in means and averages")}</label>
 <div class="actions"><button class="primary" id="recalculate">${needsFile ? t("选择文件并重算", "Select file and recalculate") : t("重新分析", "Analyze again")}</button></div>`,
  );
  $("recalculate").onclick = () => apply({ ...report.config, dnf: $("flag").checked });
}

export function importFile() {
  modal(t("导入成绩", "Import solves"), importControls());
}

export function appearance(theme) {
  modal(
    t("外观", "Appearance"),
    '<div class="choices">' +
      [
        ["dark", t("暗色", "Dark")],
        ["light", t("亮色", "Light")],
        ["auto", t("跟随系统", "System")],
      ]
        .map(
          ([id, name]) =>
            '<button class="choice ' +
            (id === theme ? "selected" : "") +
            '" data-act="color" data-id="' +
            id +
            '">' +
            icon(id) +
            name +
            (id === theme ? icon("check") : "") +
            "</button>",
        )
        .join("") +
      "</div>",
  );
}
