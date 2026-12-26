import { CONFIG } from "./constants.js";
import { AppError } from "./error-handler.js";

export function validateFile(file) {
  if (!file) throw new AppError("noFile");
  if (file.size > CONFIG.FILE.MAX_SIZE_MB * 1024 * 1024) {
    throw new AppError("tooLarge");
  }
  // Browsers may omit the MIME type or report application/octet-stream.
  // The parser validates the actual UTF-8 and JSON content.
  if (!file.name.toLowerCase().endsWith(".txt")) {
    throw new AppError("invalidFileType");
  }
}

const $ = (id) => document.getElementById(id),
  num = (x) => Number(x).toLocaleString("en-US"),
  pad = (n) => String(Number(n)).padStart(2, "0");
const safe = (x) => String(x ?? "").replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icons = {
  grip: "M9 5h.2M15 5h.2M9 12h.2M15 12h.2M9 19h.2M15 19h.2",
  edit: "M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z",
  cube: "M12 1 22 6.5v11L12 23 2 17.5v-11ZM12 23V12L2 6.5M12 12 22 6.5M7 3.75l10 5.5v11M7 20.25v-11l10-5.5",
  file: "M4 3h10l6 6v12H4ZM14 3v6h6M8 13h8M8 17h5",
  download: "M4 15v5h16v-5M12 3v12M7 10l5 5 5-5",
  load: "M4 14v6h16v-6M12 16V3M7 8l5-5 5 5",
  plus: "M12 5v14M5 12h14",
  dark: "M20.6 14.2A9 9 0 0 1 9.8 3.4 9 9 0 1 0 20.6 14.2Z",
  light:
    "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4",
  auto: "M2 4h20v13H2ZM12 17v4M8 21h8",
  lang: "M2 6h12M8 3v3m3 0q-1 7-8 11M5 9q2 4 6 6m0 6 5-12 5 12m-8-4h6",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .3-1 2.2m0 3v.2",
  down: "M6 9l6 6 6-6",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  close: "M6 6l12 12M6 18 18 6",
  pb: "M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7M12 14v6M8 21h8",
  trend: "M2 18l6-8 5 4 8-10M15 4h6v6",
  group: "M4 19v-5m5 5V5m5 14V8m5 11v-8",
  recent: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 3",
  notes: "M3 4h18v13H9l-6 4ZM7 9h10m-10 4h6",
  check: "M4 12l5 5L20 6",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.4M3 12h.4M3 18h.4",
  arrow: "M6 18 18 6M7 6h11v11",
};
const icon = (id) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[id]}"/></svg>`;
const short = (s, clock = false) => {
  if (s == null) return "—";
  const d = new Date(s * 1000);
  return (
    [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join(".") +
    (clock ? ` ${[pad(d.getHours()), pad(d.getMinutes()), pad(d.getSeconds())].join(":")}` : "")
  );
};
function fmt(ms) {
  if (ms == null) return "—";
  const sec = Math.floor(ms / 1000),
    min = Math.floor(sec / 60),
    h = Math.floor(min / 60);
  return (
    (h ? `${h}:${pad(min % 60)}:` : min ? `${min}:` : "") +
    (min ? pad(sec % 60) : sec) +
    "." +
    String(ms % 1000).padStart(3, "0")
  );
}
function btn(action, sign, title, show = false) {
  return `<button type="button" class="${show ? "control" : "icon"}" data-act="${action}"
   title="${safe(title)}" aria-label="${safe(title)}">${icon(sign)}${show ? `<span class="label">${safe(title)}</span>` : ""}</button>`;
}

function optionsRow(list, selected, action) {
  const controls = list.map(
    ([value, label]) => `<button class="${value === selected ? "selected" : ""}"
   aria-pressed="${value === selected}" data-act="${action}" data-id="${safe(value)}">${safe(label)}</button>`,
  );
  return `<div class="series">${controls.join("")}</div>`;
}

export { $, btn, fmt, icon, num, optionsRow, pad, safe, short };
