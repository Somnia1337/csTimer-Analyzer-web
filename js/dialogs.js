import { t } from "./locale.js";
import { seriesName } from "./series.js";
import { applies, uid, visible } from "./state.js";
import { rolling } from "./stats.js";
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
export function groups(sessions, groupIndex, solves) {
  modal(
    `${t("选择分组", "Sessions")} · ${sessions.length}`,
    '<input type="search" id="search" placeholder="' +
      t("搜索名称或输入 #01 精确定位", "Search by name or #01") +
      '"><div class="cols"><span>' +
      num(solves) +
      t(" 次复原", " solves") +
      "</span><span>" +
      t("最快单次", "Best time") +
      '</span></div><div class="choices" id="choices"></div>',
  );
  dlg.classList.add("session-dialog");
  function list() {
    const q = $("search").value.trim().toLowerCase();
    const exact = q.startsWith("#");
    const rank = /^#?0*([1-9]\d*)$/.exec(q)?.[1];
    const matches = sessions
      .map((a, i) => ({ a, i, hit: String(a.rank) === rank }))
      .filter(
        ({ a, hit }) =>
          hit || (!exact && (a.name.toLowerCase().includes(q) || String(a.rank).includes(q))),
      )
      .sort((a, b) => Number(b.hit) - Number(a.hit));
    $("choices").innerHTML =
      matches
        .map(({ a, i }) => {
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
  const input = $("search");
  dlg.querySelector(".inner").onkeydown = (e) => {
    if (e.isComposing || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
    const buttons = Array.from($("choices").querySelectorAll("button"));
    const i = buttons.indexOf(e.target);
    if (i < 0 && e.target !== input) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && i === 0) input.focus();
    else
      buttons[
        e.key === "ArrowDown"
          ? Math.min(i + 1, buttons.length - 1)
          : i < 0
            ? buttons.length - 1
            : i - 1
      ]?.focus();
  };
  $("search").onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") $("choices").querySelector("button")?.click();
  };
  if (innerWidth > 600) $("search").focus();
}
function slider(id, label, min, max, step, value, presets) {
  const format = (n) => (id === "percent" ? `${n}%` : step === 1 ? String(n) : n.toFixed(1));
  if (min === max)
    return `<div class="slider sides" id="${id}Row">${label}<span class="num">${value}</span><input type="hidden" id="${id}" max="${max}" value="${value}"></div>`;
  const attrs = `min="${min}" max="${max}" step="${step}" value="${value}"`;
  return `<div class="slider" id="${id}Row">
    <div class="sides"><label for="${id}">${label}</label><span class="row">
    <input class="exact num" hidden type="number" aria-label="${label}" inputmode="${step === 1 ? "numeric" : "decimal"}" required id="${id}Exact" ${attrs}>
    <button type="button" class="num" id="${id}Value" data-edit="${id}"></button></span></div>
    <input type="range" id="${id}" ${attrs}>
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
  if (kind === "trend")
    explanations.push([
      t("成功率", "Success"),
      t(
        "近 N 次中 OK 和 +2 的占比，DNF 计入总次数。",
        "OK and +2 solves divided by all N attempts, including DNFs.",
      ),
    ]);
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
      ...(kind === "trend" ? [["sr", t("成功率", "Success")]] : []),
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
      const key = type === "single" || (n === 1 && type !== "sr") ? "single" : type + n;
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
      return { item, alias: n === 1 && type !== "single" && type !== "sr" };
    },
  };
}

function recentFields(items, group, previous) {
  const max = Math.max(group.summary.count, Number(previous?.key) || 0);
  const counts = [50, 100, 200, 500].filter((n) => n <= max);
  const count = counts.find((n) => !items.some((item) => item.key === String(n))) ?? max;
  const date = (stamp) => (stamp == null ? "" : short(stamp).replaceAll(".", "-"));
  const types = [
    ["count", t("按次数", "Count")],
    ["percent", t("按比例", "Percent")],
    ["date", t("按日期", "Dates")],
    ["rolling", t("滚动", "Rolling")],
  ];
  return {
    title: t("新增近期口径", "Add recent range"),
    initial: "count",
    types,
    fields: `${slider("count", t("复原次数", "Solves"), 1, max, 1, count, counts)}
    ${slider("percent", t("复原比例", "Percentage of solves"), 1, 100, 1, 5, [5, 10, 20, 50])}
    <div id="rollingRow" class="row scope">
      ${[7, 30].map((n) => `<label class="toggle"><input type="radio" name="days" value="${n}" ${n === 7 ? "checked" : ""}>${seriesName({ key: `last-${n}` }, "recent")}</label>`).join("")}
    </div>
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
        types[3][1],
        t(
          "截至每组最后练习日，含当天。导入新成绩后，起止日期一起滚动。",
          "Count back from each session’s last practice day, inclusive. Both dates move with new solves.",
        ),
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
      if (type === "rolling") return { item: { key: `last-${$("statForm").elements.days.value}` } };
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

export function seriesDialog(kind, entries, group, needsFile, apply, index) {
  const items = visible(entries, group);
  const previous = items[index];
  const editing = Boolean(previous);
  const scope = previous?.scope ?? { rank: group.rank, name: group.name };

  const { title, types, fields, explanations, initial, read } =
    kind === "recent" ? recentFields(items, group, previous) : chartFields(kind, items);
  modal(
    editing ? t("编辑统计口径", "Edit statistic") : title,
    `<form id="statForm" novalidate>
   <div class="types" role="group" aria-label="${t("统计口径", "Statistic")}">
   ${types.map(([key, label]) => `<button type="button" data-type="${key}">${label}</button>`).join("")}
   </div>
   ${fields}
   <div class="sides scope"><label class="toggle"><input id="onlyGroup" type="checkbox" ${editing ? "disabled" : ""} ${previous?.scope ? "checked" : ""}>${t("仅本分组", "This session only")} · #${pad(group.rank)}</label>
   ${editing ? `<button class="textbtn deleteStat" type="button" data-act="remove" data-id="${index}" data-kind="${kind}">${t(kind === "recent" ? "删除口径" : "删除标签", "Delete")}</button>` : ""}</div>
   <div class="sides confirm"><span id="preview" aria-live="polite"></span>
     <button type="submit" class="primary"></button>
   </div>
   ${needsFile ? `<p>${t("刷新后需重新选择原文件，才能重算口径。", "Select the original file again to calculate this statistic after a reload.")}</p>` : ""}
   <dl class="explain">${explanations.map(([name, text]) => `<dt>${name}</dt><dd>${text}</dd>`).join("")}</dl>
 </form>`,
  );
  const form = $("statForm");
  const submit = form.querySelector('[type="submit"]');
  let type = initial;
  if (previous) {
    const { key, interval } = previous;
    const set = (id, n) => {
      $(id).value = n;
      if ($(`${id}Exact`)) $(`${id}Exact`).value = n;
    };
    if (kind === "recent") {
      if (rolling(key)) {
        type = "rolling";
        form.elements.days.value = key.slice(5);
      } else if (key.includes("-")) {
        type = "date";
        const [start, end] = key.split(",");
        $("start").value = start;
        $("latest").checked = !end;
        if (end) $("end").value = end;
      } else {
        type = key.endsWith("%") ? "percent" : "count";
        set(type, Number.parseInt(key, 10));
      }
    } else {
      type = key === "single" ? key : key.slice(0, 2);
      if (type !== "single") set("scale", Number(key.slice(2)));
      if (kind === "group") {
        $("auto").checked = interval === 0;
        if (interval) set("interval", interval / 1000);
      }
    }
  }
  let candidate;
  function update(changed) {
    if (changed?.classList.contains("exact") && changed.validity.valid)
      $(changed.id.slice(0, -5)).value = changed.value;
    for (const button of form.querySelectorAll("[data-type]"))
      button.setAttribute("aria-pressed", button.dataset.type === type);
    const result = read(type);
    const local = editing ? Boolean(previous.scope) : $("onlyGroup").checked;
    const requires = needsFile && !((type === "sr" || type === "rolling") && group.localStats);
    submit.textContent = editing
      ? requires
        ? t("选择文件并保存", "Choose file and save")
        : t("保存", "Save")
      : requires
        ? t("选择文件并添加", "Choose file and add")
        : t("添加", "Add");
    if (needsFile) form.querySelector("p").hidden = !requires;
    candidate = result.item;
    if (candidate && local) candidate.scope = scope;
    let error = result.error;
    for (const input of form.querySelectorAll('[type="range"]')) {
      const seconds = input.id === "interval";
      const value = input.valueAsNumber;

      input.style.setProperty(
        "--fill",
        `${(100 * (value - Number(input.min))) / (input.max - input.min || 1)}%`,
      );
      const exact = $(`${input.id}Exact`),
        edit = $(`${input.id}Value`);
      if (changed === input || input.disabled || input.parentElement.hidden)
        exact.value = input.value;
      exact.disabled = edit.disabled = input.disabled;
      if (input.disabled || changed === input || input.parentElement.hidden) {
        exact.hidden = true;
        edit.hidden = false;
      }
      if (!exact.validity.valid)
        error = t(
          `请输入 ${input.min}–${input.max} 之间的有效数值。`,
          `Enter a valid value from ${input.min} to ${input.max}.`,
        );
      edit.textContent = input.disabled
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

    const duplicate =
      candidate &&
      entries.find(
        (item) =>
          item !== previous &&
          (!local || applies(item, group)) &&
          uid(kind, item) === uid(kind, candidate),
      );
    if (!error && duplicate)
      error = !applies(duplicate, group)
        ? t(
            `第 ${pad(duplicate.scope.rank)} 组已有此口径`,
            `Already in session #${pad(duplicate.scope.rank)}`,
          )
        : result.alias
          ? t("1 次等同于单次，该口径已存在。", "A window of 1 is a single solve, already added.")
          : t("已存在相同口径", "Already added");
    submit.disabled =
      Boolean(error) ||
      Boolean(previous && candidate && uid(kind, previous) === uid(kind, candidate));
    $("preview").classList.toggle("invalid", Boolean(error));
    $("preview").textContent = error || seriesName(candidate, kind);
  }
  form.oninput = (e) => update(e.target);
  form.onclick = (e) => {
    const button = e.target.closest("button");
    if (button?.dataset.edit) {
      const exact = $(`${button.dataset.edit}Exact`);
      exact.hidden = false;
      button.hidden = true;
      exact.onblur = () => {
        if (exact.validity.valid) {
          exact.hidden = true;
          button.hidden = false;
        }
      };

      exact.focus();
      exact.select();
      return;
    }
    if (button?.dataset.type) {
      const next = button.dataset.type;
      if (next === "sr" && type !== next) {
        const input = $("scale");
        type = next;
        input.value = 50;
        update(input);
        return;
      }
      type = next;
    } else if (button?.dataset.preset) {
      const slider = button.closest(".slider").querySelector("[type=range]");
      slider.value = button.dataset.preset;
      update(slider);
      return;
    } else return;
    update();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!submit.disabled) apply(candidate, previous);
  };
  update();
}

export function help() {
  modal(
    t("使用说明", "Help"),
    `<div class="help">
 <p>${t("从 csTimer 导入 .txt 文件，或使用示例数据。点击分组名搜索分组，按左右方向键切换。", "Import a csTimer .txt file or try the example. Click the session name to search or use the arrow keys to switch.")}</p>
 <p>${t("点击 ＋ 添加口径。再次点击选中的标签可编辑或删除。点状下划线表示仅本分组，编辑时无法更改范围。", "Use + to add a statistic. Click the selected tag again to edit or delete it. A dotted underline marks a session-only tag. Scope is fixed when created.")}</p>
 <p>${t("在图表上滑动，或聚焦图表后按方向键查看数值。断开处表示 DNF 或记录不足。", "Hover, tap or use the arrow keys on a focused chart. Gaps indicate DNF or insufficient data.")}</p>
 <p>${t("重新导入时，只有编号和名称都相同的分组才保留专属标签。", "Session-only tags survive an import only when both the session number and name match.")}</p>
 <p>${t("趋势可添加近 N 次成功率。在近期条目上可编辑或对比上一段，拖动右侧手柄排序。展开平均 PB 可查看窗口和去尾成绩。", "Add a success rate in Trends, edit or compare each Recent range and drag its handle to reorder, or expand an average PB to inspect the solves and trimmed times.")}</p>
 <button data-act="readme" class="textbtn">README ${icon("right")}</button>
 <a href="https://github.com/Somnia1337/csTimer-Analyzer-web" target="_blank" rel="noopener">GitHub ${icon("arrow")}</a></div>`,
  );
}

export function info({ filename, count, solves, time, config }, needsFile, apply) {
  modal(
    t("分析详情", "Analysis details"),
    `<p>${safe(filename)} · ${count}${t(" 个分组", " sessions")} · ${num(solves)}${t(" 条记录", " records")}</p>
 <p>Rust / WebAssembly · ${Number(time)} ms</p>
 <p>${t("计时包含文件读取和计算，不含下载、绘图和保存。", "Timing includes reading and analysis. Downloads, rendering and saving are excluded.")}</p>
 <p>${t("此设置影响平均与去尾平均，不改变单次和成功率。", "This affects means and trimmed averages. Singles and success rates stay unchanged.")}</p>
 <label class="toggle"><input id="flag" type="checkbox" ${config.dnf ? "checked" : ""}>${t("计算平均时将 DNF 视为 OK", "Count DNF times in means and averages")}</label>
 <div class="actions"><button class="primary" id="recalculate">${needsFile ? t("选择文件并重算", "Select file and recalculate") : t("重新分析", "Analyze again")}</button></div>`,
  );
  $("recalculate").onclick = () => apply({ ...config, dnf: $("flag").checked });
}

export function confirmReplacement(filename, report, selected, result) {
  const describe = (label, data) =>
    `${safe(label)} · ${num(data.groups.length)}${t(" 个分组", " sessions")} · ${num(data.groups.reduce((sum, g) => sum + g.summary.count, 0))}${t(" 次复原", " solves")}`;
  modal(
    t("确认重算数据", "Confirm data source"),
    `
    <p>${t("数据已变化或无法核对原文件。继续将替换当前报告。", "The data changed or the original file could not be verified. Continuing replaces this report.")}</p>
    <p>${t("当前", "Current")} · ${describe(filename, report)}<br>
    ${t("新数据", "New")} · ${describe(selected.name, result)}</p>
    <div class="actions"><button type="button" data-act="close">${t("保留当前报告", "Keep current report")}</button>
    <button type="button" class="primary" id="replaceReport">${t("按新数据重算", "Use new data")}</button></div>`,
  );
  return new Promise((resolve) => {
    let accepted = false;
    dlg.addEventListener("close", () => resolve(accepted), { once: true });
    $("replaceReport").onclick = () => {
      accepted = true;
      dlg.close();
    };
  });
}

export function importFile(controls) {
  modal(t("导入成绩", "Import solves"), controls);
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
