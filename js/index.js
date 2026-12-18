import { analyze, documentContent, download, loadModule } from "./analyze.js";
import { CONFIG } from "./constants.js";
import { loadReport, readPreference, saveReport, writePreference } from "./db.js";
import { addSeries, appearance, dlg, groups, help, importFile, info, modal } from "./dialogs.js";
import { AppError, clearError, handleError } from "./error-handler.js";
import { dictionary, locale, setLanguage, t } from "./locale.js";
import { reportFragment } from "./report.js";
import {
  filename,
  finishLoading,
  groupIndex,
  jump,
  removeSeries,
  render,
  report,
  show,
  showLegacy,
  viewAction,
} from "./scripts.js";
import { analysisOptions, defaults } from "./series.js";
import { $, validateFile } from "./ui-manager.js";

const { LOCALE_KEY, THEME_KEY } = CONFIG.STORAGE;
const system = matchMedia("(prefers-color-scheme: light)");
const input = $("file2");
let theme = readPreference(THEME_KEY) || "dark";
let source,
  example = false,
  restoring = true;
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
async function openExample(save = true) {
  try {
    const [blob] = await Promise.all([download("./example.txt"), loadModule()]);
    if (restoring)
      await run(new File([blob], "example.txt"), { sample: true, automatic: true, save });
  } catch (error) {
    if (restoring) {
      finishLoading();
      handleError(error);
    }
  }
}

async function restore() {
  const saved = await loadReport();
  if (!restoring) return;
  if (!saved) return openExample();
  if (saved.format === 1 || saved.format === 2) {
    const data = saved.report;
    if (
      !Array.isArray(data?.groups) ||
      !data.groups.length ||
      !Array.isArray(data.errors) ||
      !data.groups.every(
        (group) =>
          group?.summary?.count > 0 &&
          typeof group.name === "string" &&
          Array.isArray(group.sections),
      )
    ) {
      throw new Error("Invalid report snapshot");
    }
    example = saved.example === true;
    if (saved.format === 1) {
      // Old reports did not store the requested interval. Preserve their displayed bins.
      const charts = (kind) =>
        data.groups[0].sections
          .filter((s) => s.kind === kind)
          .map((s) => (kind === "group" ? { key: s.key, interval: s.step } : { key: s.key }));
      data.config = {
        trend: charts("trend"),
        pb: charts("pb"),
        group: charts("group"),
        dnf: data.dnf,
      };
    }
    // Older reports only stored the displayed range, including a localized open end.
    if (data.config && !("recent" in data.config)) {
      data.config.recent = data.groups[0].sections
        .filter((s) => s.kind === "recent")
        .map(({ key }) => {
          const [start, end] = key.split(" ~ ");
          return { key: end?.includes("-") ? `${start},${end}` : start };
        });
    }
    if (
      !["trend", "group", "pb", "recent"].every(
        (kind) =>
          Array.isArray(data.config?.[kind]) &&
          data.config[kind].every((item) =>
            kind === "recent"
              ? /^(?:[1-9]\d*|(?:[1-9]\d?|100)%|\d{4}-\d\d-\d\d(?:,\d{4}-\d\d-\d\d)?)$/.test(
                  item.key,
                )
              : /^(single|(?:mo|ao)[1-9]\d*)$/.test(item.key) &&
                (kind !== "group" || (Number.isSafeInteger(item.interval) && item.interval >= 0)),
          ) &&
          data.groups.every(
            (group) =>
              group.sections.filter((s) => s.kind === kind).length === data.config[kind].length,
          ),
      )
    ) {
      throw new Error("Invalid cached statistics");
    }
    show(data, saved.label);
    if (saved.format === 1 && example) await openExample();
    return;
  }
  // Versions through 0.15 saved Markdown reports as HTML, sometimes in Blob chunks.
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

async function saveCurrent() {
  await saveReport({ format: 2, report, label: filename, example });
}

// Commit before replacing the tag row so an immediate reload sees the new list.
async function remove(kind, index) {
  $("main").ariaBusy = "true";
  removeSeries(kind, index);
  let failure;
  try {
    await saveCurrent();
  } catch (error) {
    failure = new AppError("cacheError", error);
  } finally {
    $("main").ariaBusy = "false";
    render();
    if (failure) handleError(failure);
  }
}

function reanalyze(config, added) {
  const params = { sample: example, reset: false, config, added };
  if (source || example) return run(source, params);
  // Restored reports contain computed series, not a copy of the original file.
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".txt";
  picker.onchange = () => {
    if (picker.files.length) run(picker.files[0], params);
  };
  picker.click();
}

function run(
  file,
  {
    sample = false,
    reset = true,
    automatic = false,
    save = true,
    config = automatic ? defaults : (report?.config ?? defaults),
    added,
  } = {},
) {
  const text = analysisOptions(config);
  restoring = false;
  queue = queue
    .then(async () => {
      clearError();
      const progress = $("toast");
      // A modal sits above all content outside it, including fixed status messages.
      if (dlg.open) dlg.append(progress);
      progress.textContent = t("正在分析…", "Analyzing…");
      progress.hidden = false;
      $("main").ariaBusy = "true";
      const controls = dlg.querySelectorAll("button:enabled:not([data-act=close]),input:enabled");
      controls.forEach((el) => {
        el.disabled = true;
      });
      try {
        const selected =
          sample && !file ? new File([await download("./example.txt")], "example.txt") : file;
        validateFile(selected);
        const result = await analyze(text, selected);
        source = selected;
        example = sample;
        if (!automatic) dlg.close();
        result.config = structuredClone(config);
        show(result, selected.name, reset, added);
        if (reset) window.scrollTo(0, 0);
        if (save)
          await saveCurrent().catch((error) => handleError(new AppError("cacheError", error)));
      } finally {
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
      handleError(error);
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

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-act]");
  if (!button) return;
  const { act, id } = button.dataset;
  if (act === "close") {
    dlg.close();
    return;
  }
  if ($("main").ariaBusy === "true") return;
  clearError();
  switch (act) {
    case "groups":
      groups();
      break;
    case "info":
      info(!source && !example, reanalyze);
      break;
    case "help":
      help();
      break;
    case "changes":
    case "readme":
    case "feedback":
      docs(act);
      break;
    case "add": {
      const kind = button.dataset.kind;
      addSeries(kind, !source && !example, (item) => {
        const config = report.config;
        reanalyze({ ...config, [kind]: [...config[kind], item] }, kind);
      });
      break;
    }
    case "remove": {
      queue = queue.then(() => remove(button.dataset.kind, Number(id))).catch(handleError);
      break;
    }
    case "import":
      importFile();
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
  if (!report || dlg.open || e.altKey || e.metaKey || e.ctrlKey || e.target.matches("input,canvas"))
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
