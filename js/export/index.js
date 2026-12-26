import { dlg, modal } from "../dialogs.js";
import { t } from "../locale.js";
import { $, icon, num, safe } from "../ui-manager.js";
import { htmlReport } from "./html.js";
import { chartTitle, encode, paint, sizes } from "./png.js";

const styles = document.createElement("link");
styles.rel = "stylesheet";
styles.href = new URL("../../css/export.css", import.meta.url).href;
document.head.append(styles);

function check(name, label, checked = false) {
  return `<label><input type="checkbox" name="${name}" ${checked ? "checked" : ""}>${label}</label>`;
}

function save(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export function openExport(report, index, chart) {
  const group = report.groups[index];
  const cursor = $("cursor");
  const pin =
    chart && cursor && !cursor.hidden
      ? {
          pos: Number(cursor.dataset.pos),
          percent: Number(cursor.dataset.mark),
          text: $("reading").textContent,
        }
      : null;
  const themes = [
    t("暗色", "Dark"),
    t("亮色", "Light"),
    t("深海", "Ocean"),
    t("森林", "Forest"),
    t("紫藤", "Wisteria"),
  ];
  const light = document.documentElement.classList.contains("light");
  const sessions = report.groups
    .map(
      (g, i) =>
        `<label><input type="checkbox" name="session" value="${i}" ${i === index ? "checked" : ""}><span>#${safe(g.rank)}　${safe(g.name)}</span><small>${num(g.summary.count)}</small></label>`,
    )
    .join("");
  modal(
    t("导出", "Export"),
    `
    <form id="exportForm">
    <div class="series">
      <button type="button" id="htmlMode">${icon("file")}${t("HTML 交互报告", "HTML report")}</button>
      <button type="button" id="pngMode">${icon("trend")}${t("PNG 分享图", "PNG image")}</button>
    </div>
    <div id="htmlOptions">
      <h3 class="sides">${t("选择分组", "Sessions")}<button type="button" class="textbtn" id="allGroups"></button></h3>
      <div class="exportSessions">${sessions}</div>
      <h3>${t("附加内容", "Include")}</h3>
      <div class="row">${check("dates", t("日期与时间", "Dates and times"), true)}${check("notes", t("注释", "Comments"))}${check("moves", t("PB 和注释中的打乱", "PB and comment scrambles"))}</div>
      <p>${t("浏览器可离线打开只读报告。含分组名和逐次成绩，不含源文件名。关闭日期会移除按日期统计的近期条目。", "Open offline in a browser. Includes session names and individual results, without the source filename. Removing dates excludes date-based recent ranges.")}</p>
    </div>
    <div id="pngOptions" hidden>${
      chart
        ? `
      <div class="exportPreview"><canvas id="preview" aria-label="${t("分享图预览", "Image preview")}"></canvas></div>
      <label>${t("标题", "Title")}<input name="title" maxlength="48" placeholder="${t("可选", "Optional")}"></label>
      <div class="row">
      <label>${t("比例", "Ratio")}<select name="ratio">${Object.entries(sizes)
        .map(([ratio, size]) => `<option value="${ratio}">${ratio} · ${size.join(" × ")}</option>`)
        .join("")}</select></label>
      <label>${t("主题", "Theme")}<select name="palette">${themes.map((v, i) => `<option value="${i}" ${i === Number(light) ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      </div>
      <div class="row">${check("name", t("分组名", "Session"), true)}${check("date", t("日期", "Dates"))}${check("metrics", t("关键指标", "Metrics"), true)}${chart.s.kind !== "pb" && !chart.s.rate ? check("guides", t("参考线", "Guides"), true) : ""}${pin ? check("pin", t("固定读数", "Pinned reading"), true) : ""}</div>
      <div class="row signature">${check("brand", t("署名", "Signature"), true)}<input name="signature" aria-label="${t("署名内容", "Signature text")}" value="csTimer Analyzer" maxlength="48"></div>
      `
        : `<p>${t("请先打开有图表的趋势、分布或 PB 历史口径。", "Open a visible trend, distribution or PB chart first.")}</p>`
    }</div>
    <div class="sides"><small id="exportStatus" role="status"></small><button class="primary" id="saveExport">${icon("download")}${t("下载", "Download")}</button></div>
    </form>`,
    true,
  );
  const form = $("exportForm"),
    saveButton = $("saveExport"),
    status = $("exportStatus"),
    preview = $("preview");
  const boxes = Array.from(form.querySelectorAll("[name=session]"));
  let png = false;
  function update() {
    $("modalError").textContent = "";
    $("htmlOptions").hidden = png;
    $("pngOptions").hidden = !png;
    for (const [button, selected] of [
      [$("htmlMode"), !png],
      [$("pngMode"), png],
    ]) {
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", selected);
    }
    const count = boxes.filter((b) => b.checked).length;
    $("allGroups").textContent =
      count === boxes.length ? t("仅当前组", "Current only") : t("全选", "Select all");
    status.textContent = png
      ? chart
        ? chartTitle(chart.s)
        : ""
      : t(`已选 ${count} 个分组`, `${count} selected`);
    saveButton.disabled = png ? !chart : !count;
    if (png && chart) {
      form.elements.signature.disabled = !form.elements.brand.checked;
      const options = Object.fromEntries(new FormData(form));
      options.pin = options.pin ? pin : null;
      paint(preview, group, chart, options);
    }
  }
  $("htmlMode").onclick = () => {
    png = false;
    update();
  };
  $("pngMode").onclick = () => {
    png = true;
    update();
  };
  $("allGroups").onclick = () => {
    const all = boxes.every((b) => b.checked);
    boxes.forEach((box, i) => {
      box.checked = !all || i === index;
    });
    update();
  };
  form.oninput = update;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saveButton.disabled || form.inert) return;
    const selected = report.groups.filter((_, i) => boxes[i].checked);
    form.inert = true;
    status.textContent = t("正在生成…", "Preparing…");
    try {
      const blob = png
        ? await encode(preview)
        : await htmlReport(report, selected, Object.fromEntries(new FormData(form)));
      if (!dlg.open || !form.isConnected) return;
      save(blob, png ? `csTimer-${chart.s.kind}-${chart.s.key}.png` : "csTimer-report.html");
      dlg.close();
    } catch {
      if (!form.isConnected) return;
      update();
      $("modalError").textContent = png
        ? t("图片生成失败，请重试。", "Could not encode image. Retry.")
        : t(
            "报告生成失败，请检查网络连接后重试。",
            "Could not prepare the report. Check your connection and retry.",
          );
    } finally {
      form.inert = false;
    }
  };
  update();
}
