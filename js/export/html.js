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
    errors: [],
    zone: dates ? report.zone : undefined,
  };
}

async function resource(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error(path);
  return response.text();
}

// Data modules have no relative base URL. Give sibling imports stable bare names.
async function viewerModules() {
  const names = [
    "charts",
    "constants",
    "dialogs",
    "error-handler",
    "example",
    "locale",
    "scripts",
    "series",
    "state",
    "stats",
    "ui-manager",
    "export/viewer",
  ];
  const entries = await Promise.all(
    names.map(async (name) => {
      const source = await resource(`../${name}.js`);
      const code = source.replaceAll(/from "\.\.?\//g, 'from "viewer/');
      const bytes = new TextEncoder().encode(code);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return [`viewer/${name}.js`, `data:text/javascript;base64,${btoa(binary)}`];
    }),
  );
  return { imports: Object.fromEntries(entries) };
}

export async function htmlReport(report, selected, options) {
  const [data, modules, css] = await Promise.all([
    snapshot(report, selected, options),
    viewerModules(),
    resource("../../css/style.css"),
  ]);
  const light = document.documentElement.classList.contains("light");
  return new Blob(
    [
      `<!doctype html>
<html lang="${locale}" class="${light ? "light" : ""}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>csTimer Analyzer</title>
<style>${css}
footer, [data-act="import"], [data-act="export"], [data-act="help"], [data-act="moves"], [data-act="info"],
.add, .remove, .grip, [data-act="edit"], .stat svg {display:none!important}
${options.notes ? "" : '[data-id="notes"]{display:none}'}
.tool .icon[data-act="theme"]{display:flex}
</style>
<main id="main" data-version="${safe($("main").dataset.version)}">请用现代浏览器打开此文件并启用 JavaScript。Open this file in a modern browser with JavaScript enabled.</main>
<dialog id="modal" aria-labelledby="dialogTitle"></dialog>
<script type="application/json" id="snapshot">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>
<script type="importmap">${JSON.stringify(modules)}</script>
<script type="module">import "viewer/export/viewer.js";</script></html>`,
    ],
    { type: "text/html;charset=utf-8" },
  );
}
