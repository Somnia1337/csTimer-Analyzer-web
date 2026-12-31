import { exampleScramble } from "../example.js";
import { locale } from "../locale.js";
import { retained } from "../state.js";
import { $, safe } from "../ui-manager.js";

async function snapshot(report, selected, { dates, notes, moves }) {
  const config = retained(report.config, selected);
  if (!dates) config.recent = config.recent.filter((item) => !item.key.includes("-"));
  const groups = [];
  for (const group of selected) {
    const { id, rank, name, summary, dnfs, failed, plus, singles } = group;
    const sections = [];
    for (const s of group.sections) {
      if (!dates && s.kind === "recent" && s.uid.includes("-")) continue;
      if (s.kind === "notes" && !notes) continue;
      if (!s.rows) {
        sections.push(s);
        continue;
      }
      const rows = [];
      for (const { i, t, state, value, at, msg, scr } of s.rows) {
        const row = { i, t, state, value };
        if (dates) row.at = at;
        if (notes) row.msg = msg;
        if (moves) row.scr = scr === null ? await exampleScramble(report.sourceId, group, i) : scr;
        rows.push(row);
      }
      sections.push({ ...s, rows });
    }
    const copy = { id, rank, name, summary, dnfs, failed, plus, singles, sections };
    if (dates)
      Object.assign(copy, { from: group.from, to: group.to, dates: group.dates, days: group.days });
    groups.push(copy);
  }
  return {
    groups,
    config,
    show: report.show,
    dnf: report.dnf,
    errors: dates
      ? report.errors.filter((e) => e.code === "undated" && selected.some((g) => g.id === e.id))
      : [],
    zone: dates ? report.zone : undefined,
  };
}

async function resource(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(path);
  return response.text();
}

export async function htmlReport(report, selected, options) {
  const version = $("main").dataset.version;
  const [data, viewer, css] = await Promise.all([
    snapshot(report, selected, options),
    resource(`../../assets/viewer.js?v=${encodeURIComponent(version)}`),
    resource("../../css/style.css"),
  ]);
  if (!viewer.startsWith(`// csTimer viewer ${version}\n`))
    throw new Error("Viewer version mismatch");
  const light = document.documentElement.classList.contains("light");
  return new Blob(
    [
      `<!doctype html>
<html lang="${locale}" class="${light ? "light" : ""}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>csTimer Analyzer</title>
<style>${css}
footer, [data-act="import"], [data-act="export"], [data-act="help"], [data-act="moves"], [data-act="info"],
.add, .remove, .grip, [data-act="edit"], .stat svg {display:none!important}
${options.notes ? "" : '[data-id="notes"]{display:none}'}
.tool .icon[data-act="theme"]{display:flex}
</style>
<main id="main" data-version="${safe(version)}">请用现代浏览器打开此文件并启用 JavaScript。Open this file in a modern browser with JavaScript enabled.</main>
<dialog id="modal" aria-labelledby="dialogTitle"></dialog>
<script type="application/json" id="snapshot">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>
<script type="module">${viewer}</script></html>`,
    ],
    { type: "text/html;charset=utf-8" },
  );
}
