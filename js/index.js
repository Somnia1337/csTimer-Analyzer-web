import { analyze, documentContent, download, measure, scrambles } from "./analyze.js";
import { CONFIG } from "./constants.js";
import { loadReport, readPreference, revisionOf, saveReport, writePreference } from "./db.js";
import {
  appearance,
  confirmReplacement,
  dlg,
  groups,
  help,
  importFile,
  info,
  modal,
  seriesDialog,
} from "./dialogs.js";
import { AppError, clearError, handleError } from "./error-handler.js";
import { omitted, previewPath, revealScramble } from "./example.js";
import { dictionary, locale, setLanguage, t } from "./locale.js";
import {
  activeChart,
  filename,
  finishLoading,
  groupIndex,
  importControls,
  jump,
  removeSeries,
  render,
  report,
  show,
  showLegacy,
  total,
  undoRemoval,
  viewAction,
} from "./scripts.js";
import { defaults, derived } from "./series.js";
import { beforeChange, moveRange, normalizeSnapshot, reportSchema } from "./state.js";
import { localCalendar, singles } from "./stats.js";
import { $, validateFile } from "./ui-manager.js";

const { LOCALE_KEY, THEME_KEY } = CONFIG.STORAGE;
const system = matchMedia("(prefers-color-scheme: light)");
const input = $("file2");
let theme = readPreference(THEME_KEY) || "dark";
let source,
  example = false,
  loadingExample = false,
  restoring = true;
let revision = 0,
  task;
let queue = Promise.resolve();

function preference(key, value) {
  if (!writePreference(key, value)) handleError(new AppError("preferenceError"));
}
function applyTheme() {
  document.documentElement.classList.toggle(
    "light",
    theme === "light" || (theme === "auto" && system.matches),
  );
  render();
}
setLanguage(readPreference(LOCALE_KEY));
applyTheme();
system.onchange = () => {
  if (theme === "auto") applyTheme();
};

// A local import must be able to overtake a slow example download.
function openExample(save = true) {
  return run(null, { sample: true, automatic: true, save });
}

async function restore() {
  const began = performance.now();
  const saved = await loadReport();

  if (!restoring) return;
  revision = revisionOf(saved);
  if (!saved) return openExample();
  if (saved.format === 1 || saved.format === 2) {
    const data = localCalendar(normalizeSnapshot(saved.report));
    example = saved.example === true;
    await publish(data, saved.label, { save: false });
    measure("report.restore", { start: began });
    return;
  }
  // Versions through 0.15 saved Markdown reports as HTML, sometimes in Blob chunks.
  const { reportFragment } = await import("./report.js");
  if (!restoring) return;
  const snapshot =
    typeof saved === "string" ? { parts: [saved], label: dictionary.report, locale } : saved;
  const fragment = document.createDocumentFragment();
  for (const part of snapshot.parts) {
    const html = part instanceof Blob ? await part.text() : part;
    if (!restoring) return;
    fragment.append(reportFragment(html));
  }
  if (!fragment.querySelector('a[id^="session"]')) return openExample();
  showLegacy(fragment, snapshot.label, snapshot.locale);
  // An old example can be recomputed. An arbitrary user's .txt cannot be
  // identified by filename alone, even when the name is "example.txt".
  if (
    snapshot.label === "example.txt" &&
    ["Report (example file)", "分析报告 (示例文件)"].includes(snapshot.title)
  ) {
    await openExample();
  }
}
restore().catch((error) => {
  if (restoring) {
    handleError(new AppError("restoreError", error));
    // A failed read may hide a valid report. Never write over it.
    openExample(false);
  }
});

async function persist(data, label, replace) {
  try {
    const began = performance.now();
    const next = await saveReport(
      { format: 2, report: data, label, example },
      replace ? undefined : revision,
    );
    measure("report.save", { start: began });
    if (next === null) return "conflict";
    revision = next;
  } catch (error) {
    console.error(error);
    return "cacheError";
  }
  return null;
}

// Publish a complete view even when storage fails. A reload still sees the last commit.
async function publish(data, label, { save = true, replace = false, ...view }) {
  const failure = save ? await persist(data, label, replace) : null;
  const began = performance.now();
  show(data, label, { ...view, sample: example, issue: failure ?? view.issue });
  measure("report.render", { start: began });
}

async function editSeries(kind, index) {
  $("main").ariaBusy = "true";
  try {
    const edit = kind ? removeSeries(kind, index) : undoRemoval();
    if (!edit) return;
    const { data, ...view } = edit;
    await publish(data, filename, { reset: false, ...view });
  } finally {
    $("main").ariaBusy = "false";
  }
}

function pickFile(use) {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".txt";
  picker.onchange = () => {
    if (picker.files.length) use(picker.files[0]);
  };
  picker.click();
}

function reanalyze(config, change) {
  const params = { sample: example, reset: false, config, change };
  if (source || example) return run(source, params);
  // Restored reports contain computed series, not a copy of the original file.
  pickFile((file) => run(file, params));
}

function windowMoves(button, end) {
  const slots = Array.from(dlg.querySelectorAll(".solve"));
  const group = report.groups[groupIndex],
    version = report.sourceId,
    sample = example;
  // Recovered rows can shift PB indices in snapshots created by older parsers.
  if (
    report.schema !== reportSchema &&
    report.errors.some(
      (e) =>
        e.id === group.id &&
        e.first <= end &&
        (e.code === "error.time" || e.code === "error.shape" || e.code === "error.epoch"),
    )
  ) {
    $("modalError").textContent = t(
      "旧报告跳过了记录，请重新导入文件后查看打乱。",
      "Reimport the file to check scrambles for a report with skipped solves.",
    );
    return;
  }
  async function read(file) {
    if (!button.isConnected) return;
    button.disabled = true;
    try {
      if (!sample) validateFile(file);
      const rows = await scrambles(
        file ?? (await download(previewPath)),
        sample,
        version,
        group.id,
        end,
        slots.length,
      );
      if (!button.isConnected) return;
      rows.forEach((text, i) => {
        const code = document.createElement("code");
        slots[i].append(code);
        if (sample && text === omitted) {
          code.dataset.solve = end - slots.length + i + 1;
          revealScramble(code, version, group);
        } else code.textContent = text || "—";
      });
      button.remove();
    } catch (error) {
      button.disabled = false;
      if (button.isConnected && dlg.open) handleError(error);
    }
  }
  if (source || sample) read(source);
  else pickFile(read);
}

function run(
  file,
  {
    sample = false,
    reset = true,
    automatic = false,
    save = true,
    config = automatic ? defaults : (report?.config ?? defaults),
    change,
  } = {},
) {
  restoring = false;
  task?.abort();
  const controller = new AbortController();
  task = controller;
  const { signal } = controller;
  queue = queue
    .then(async () => {
      if (signal.aborted) return;
      clearError();
      const progress = $("toast");
      // A modal sits above all content outside it, including fixed status messages.
      const inModal = dlg.open && !automatic;
      if (inModal) dlg.append(progress);
      const status = document.createElement("span"),
        cancel = document.createElement("button");
      const stop = () => controller.abort();
      loadingExample = automatic;
      if (inModal) dlg.addEventListener("close", stop);
      cancel.textContent = inModal
        ? t("取消（关闭也会取消）", "Cancel (closing also cancels)")
        : t("取消", "Cancel");
      cancel.onclick = stop;
      progress.replaceChildren(status, cancel);
      const stage = (text) => {
        signal.throwIfAborted();
        if (inModal && !dlg.open) throw new DOMException("Closed", "AbortError");
        status.textContent = text;
      };
      const timer = setTimeout(() => {
        progress.hidden = false;
      }, 180);
      $("main").ariaBusy = "true";
      const controls = automatic
        ? []
        : dlg.querySelectorAll(".inner button:enabled,.inner input:enabled");
      controls.forEach((el) => {
        el.disabled = true;
      });
      try {
        stage(t("读取文件", "Reading file"));
        let selected = file;
        if (sample && !file) {
          const blob = await download(previewPath, signal);
          selected = new File([blob], "example.txt");
        }
        signal.throwIfAborted();
        validateFile(selected);
        if (selected.size >= 1024 * 1024) progress.hidden = false;
        const result = await analyze(config, selected, sample, report, change, stage, signal);
        signal.throwIfAborted();
        if (inModal && !dlg.open) return;
        dlg.removeEventListener("close", stop);
        if (
          !reset &&
          selected !== source &&
          (!result.sourceId || result.sourceId !== report.sourceId)
        ) {
          clearTimeout(timer);
          progress.hidden = true;
          if (!dlg.open || !(await confirmReplacement(filename, report, selected, result))) return;
        }
        signal.throwIfAborted();
        task = null;
        loadingExample = false;
        document.body.append(progress);
        status.textContent = t("保存报告", "Saving report");
        cancel.hidden = true;
        source = selected;
        example = sample;
        if (!automatic) dlg.close();

        await publish(result, selected.name, {
          save,
          issue: save ? null : "localOnly",
          replace: reset && !automatic,
          reset,
          change,
        });
        if (reset) window.scrollTo(0, 0);
      } finally {
        clearTimeout(timer);
        dlg.removeEventListener("close", stop);
        loadingExample = false;
        if (task === controller) task = null;
        progress.hidden = true;
        document.body.append(progress);
        $("main").ariaBusy = "false";
        controls.forEach((el) => {
          el.disabled = false;
        });
      }
    })
    .catch((error) => {
      finishLoading();
      if (!signal.aborted && error.name !== "AbortError") handleError(error);
    });
  return queue;
}

async function docs(action) {
  const [title, path] = {
    readme: ["README", t("./README-ZH.md", "./README.md")],
    changes: [t("更新日志", "Changelog"), "./docs/CHANGELOG.md"],
    feedback: [t("反馈", "Feedback"), "./docs/feedback.md"],
  }[action];
  modal(title, '<article id="document" class="markdown"></article>', true);
  const container = $("document");
  container.textContent = t("加载中…", "Loading…");
  try {
    const fragment = await documentContent(path);
    if (!dlg.open || !container.isConnected) return;
    container.replaceChildren(fragment);
    if (action === "feedback") {
      const frame = document.createElement("iframe");
      frame.src =
        "https://tally.so/embed/3y7ypg?alignLeft=1&hideTitle=1&transparentBackground=1&dynamicHeight=1";
      frame.title = title;
      container.prepend(frame);
    }
  } catch (error) {
    if (dlg.open && container.isConnected) {
      container.replaceChildren();
      handleError(error);
    }
  }
}

function manageSeries(kind, index) {
  const localStats = report.groups.every(singles);
  seriesDialog(
    kind,
    report.config[kind],
    {
      rank: report.groups[groupIndex].rank,
      name: report.groups[groupIndex].name,
      summary: report.groups[groupIndex].summary,
      localStats,
      from: report.groups[groupIndex].from,
      to: report.groups[groupIndex].to,
    },
    !source && !example,
    (item, previous) => {
      const config = report.config;
      const entries = config[kind].slice();
      if (previous) entries[entries.indexOf(previous)] = item;
      else if (kind === "recent") entries.unshift(item);
      else entries.push(item);
      const next = { ...config, [kind]: entries },
        change = { kind, item, previous };
      if (derived(item.key) && localStats) {
        dlg.close();
        queue = queue
          .then(async () => {
            $("main").ariaBusy = "true";
            try {
              await publish(
                localCalendar(normalizeSnapshot({ ...beforeChange(report, change), config: next })),
                filename,
                {
                  reset: false,
                  change,
                },
              );
            } finally {
              $("main").ariaBusy = "false";
            }
          })
          .catch(handleError);
      } else reanalyze(next, change);
    },
    index,
  );
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const { act, id } = button.dataset;
  if (act === "close") {
    dlg.close();
    return;
  }
  if ($("main").ariaBusy === "true" && !(loadingExample && (act === "import" || act === "browse")))
    return;
  clearError();
  switch (act) {
    case "reload":
      location.reload();
      break;
    case "export":
      import("./export/index.js")
        .then(({ openExport }) => openExport(report, groupIndex, activeChart))
        .catch(() => handleError(new AppError("networkError")));
      break;
    case "groups":
      groups(
        report.groups.map(({ rank, name, summary }) => ({ rank, name, summary })),
        groupIndex,
        total(),
      );
      break;
    case "info":
      info(
        {
          filename,
          count: report.groups.length,
          solves: total(),
          time: report.time,
          config: report.config,
        },
        !source && !example,
        reanalyze,
      );
      break;
    case "help":
      help();
      break;
    case "changes":
    case "readme":
    case "feedback":
      docs(act);
      break;
    case "choose":
      if (!button.matches(".stats .selected")) {
        viewAction(act, id);
        break;
      }
      manageSeries(button.dataset.kind, Number(id));
      break;
    case "edit":
      manageSeries(button.dataset.kind, Number(id));
      break;
    case "add":
      manageSeries(button.dataset.kind);
      break;
    case "moves":
      windowMoves(button, +id);
      break;
    case "undo":
    case "remove": {
      if (dlg.open) dlg.close();
      queue = queue.then(() => editSeries(button.dataset.kind, Number(id))).catch(handleError);
      break;
    }
    case "import":
      importFile(importControls());
      break;
    case "browse":
      input.click();
      break;
    case "sample":
      run(null, { sample: true });
      break;
    case "lang":
      setLanguage(t("en", "zh-CN"));
      render();
      preference(LOCALE_KEY, locale);
      break;
    case "theme":
      appearance(theme);
      break;
    case "color":
      dlg.close();
      theme = id;
      applyTheme();
      preference(THEME_KEY, theme);
      break;
    default:
      viewAction(act, id);
  }
});
document.addEventListener("keydown", (e) => {
  if (
    !report ||
    dlg.open ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    e.target.closest("input,canvas,#cursor")
  )
    return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    jump(groupIndex + (e.key === "ArrowRight" ? 1 : -1));
  }
});
input.onclick = () => {
  input.value = "";
};
window.run = () => run(input.files[0]);
input.oncancel = () => {
  if ((loadingExample || example) && dlg.querySelector("[data-drop]")) dlg.close();
};
input.onchange = () => {
  if (input.files.length) window.run();
};
const dropZone = () =>
  document.querySelector("dialog[open] [data-drop]") ?? document.querySelector("main [data-drop]");
window.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone()?.classList.add("drag");
});
window.addEventListener("dragleave", () => dropZone()?.classList.remove("drag"));
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone()?.classList.remove("drag");
  const file = e.dataTransfer.files[0];
  if (file) run(file);
});

function reorder(row, to) {
  const from = Number(row.dataset.index);
  if (from === to || !row.isConnected || $("main").ariaBusy === "true") return;
  $("main").ariaBusy = "true";
  queue = queue
    .then(async () => {
      try {
        const data = moveRange(report, report.groups[groupIndex], from, to);
        await publish(data, filename, { reset: false, moved: to });
      } finally {
        $("main").ariaBusy = "false";
      }
    })
    .catch(handleError);
}

document.addEventListener("keydown", (e) => {
  if (!e.target.closest(".grip") || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
  e.preventDefault();
  const row = e.target.closest(".range"),
    next = e.key === "ArrowUp" ? row.previousElementSibling : row.nextElementSibling;
  if (next?.matches(".range")) reorder(row, Number(next.dataset.index));
});

document.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest(".grip");
  if (!grip || !e.isPrimary || e.button !== 0 || $("main").ariaBusy === "true") return;
  const row = grip.closest(".range"),
    rows = Array.from(row.parentElement.querySelectorAll(".range"));
  const id = e.pointerId;
  let y = e.clientY,
    target = row,
    frame;
  grip.setPointerCapture(id);
  row.classList.add("dragging");
  function update() {
    if (!row.isConnected) return;
    const next = rows.find((r) => y < r.getBoundingClientRect().bottom) ?? rows.at(-1);
    if (next !== target) {
      target.classList.remove("insertBefore", "insertAfter");
      target = next;
      if (target !== row)
        target.classList.add(
          rows.indexOf(target) < rows.indexOf(row) ? "insertBefore" : "insertAfter",
        );
    }
    const speed = y < 50 ? -12 : y > innerHeight - 50 ? 12 : 0;
    if (speed) {
      window.scrollBy(0, speed);
      frame = requestAnimationFrame(update);
    }
  }
  function finish() {
    cancelAnimationFrame(frame);
    row.classList.remove("dragging");
    target.classList.remove("insertBefore", "insertAfter");
    document.removeEventListener("keydown", cancel);
    grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null;
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
  }
  function cancel(event) {
    if (event.key === "Escape") finish();
  }
  document.addEventListener("keydown", cancel);
  grip.onpointermove = (event) => {
    y = event.clientY;
    cancelAnimationFrame(frame);
    update();
  };
  grip.onlostpointercapture = finish;
  grip.onpointerup = () => {
    finish();
    reorder(row, rows.indexOf(target));
  };
});
