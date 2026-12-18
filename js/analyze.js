import init, {
  clear_analysis,
  get_session_count,
  init_analysis,
  render_markdown,
  report_info,
  report_session,
} from "../pkg/cstimer_analyzer_web.js";
import { AppError } from "./error-handler.js";
import { locale, t } from "./locale.js";
import { reportFragment } from "./report.js";

export async function download(path) {
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch (error) {
    throw new AppError("networkError", error);
  }
}

export async function documentContent(path) {
  const file = await download(path);
  await loadModule();
  return reportFragment(render_markdown(await file.text()));
}

export async function loadModule() {
  try {
    await init();
  } catch (error) {
    throw new AppError("loadError", error);
  }
}

async function initialize(file, options) {
  let data;
  try {
    data = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    throw new AppError("readError", error);
  }
  init_analysis(options, data, locale);
}

export async function analyze(options, file) {
  await loadModule();
  const start = performance.now();
  await initialize(file, options);
  try {
    const count = get_session_count();
    const { valid, errors, show, dnf } = JSON.parse(report_info());
    if (!count) {
      const message = valid
        ? t("没有可用分组。", "No valid sessions.")
        : t(
            "分析中止，请至少启用一个分析选项。",
            "Analysis aborted. Enable at least one analysis option.",
          );
      throw new AppError([message, ...errors].join("\n"));
    }
    const report = { errors, show, dnf, groups: [] };
    // Yield by time budget, including in background tabs without animation frames.
    let deadline = performance.now() + 12;
    for (let i = 0; i < count; i++) {
      report.groups.push(JSON.parse(report_session(i)));
      if (performance.now() >= deadline) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        deadline = performance.now() + 12;
      }
    }
    report.time = Math.round(performance.now() - start);
    return report;
  } finally {
    clear_analysis();
  }
}
