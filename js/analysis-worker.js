import init, {
  clear_analysis,
  get_session_count,
  init_analysis,
  render_markdown,
  report_delta,
  report_extra,
  report_info,
  report_session,
  window_scrambles,
} from "../pkg/cstimer_analyzer_web.js";
import { AppError } from "./error-handler.js";
import { expandPreview, omitted } from "./example.js";
import { diagnostic, locale, setLanguage, t } from "./locale.js";
import { analysisOptions, derived } from "./series.js";
import { applies, normalizeSnapshot, reportSchema, retained } from "./state.js";
import { localCalendar } from "./stats.js";

function measure(name, options) {
  performance.clearMeasures(name);
  performance.measure(name, options);
}

async function loadModule() {
  try {
    await init();
  } catch (error) {
    throw new AppError("loadError", error);
  }
}

async function readInput(file, sample) {
  let data;
  try {
    data = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    throw new AppError("readError", error);
  }
  // Fingerprint the same bytes that go to Rust. Never store the original file.
  let sourceId;
  if (sample) {
    const preview = JSON.parse(new TextDecoder().decode(data));
    sourceId = preview.sampleVersion;
    if (preview.deltaSeconds)
      data = new TextEncoder().encode(JSON.stringify(expandPreview(preview)));
    if (!sourceId) throw new AppError("networkError");
  } else if (crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest("SHA-256", data);
      sourceId = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join(
        "",
      );
    } catch {
      // Without a fingerprint, ask before replacing a restored local report.
    }
  }
  return { sourceId, data };
}

async function scrambles(file, sample, expected, id, end, size) {
  const { sourceId, data } = await readInput(file, sample);
  if (!sourceId || sourceId !== expected)
    throw new AppError(
      t("请重新选择原文件或重新分析。", "Select the original file or analyze again."),
    );
  return JSON.parse(window_scrambles(data, id, end, size));
}

self.onmessage = async ({ data }) => {
  const { id, language, operation } = data;
  performance.clearMeasures();
  setLanguage(language);
  try {
    const loading = performance.now();
    await loadModule();
    measure("report.module", { start: loading });
    let result;
    if (operation === "markdown") result = render_markdown(await data.file.text());
    else if (operation === "scrambles") result = await scrambles(...data.args);
    else result = await analyze(data, (text) => self.postMessage({ id, text }));
    const timings = performance
      .getEntriesByType("measure")
      .map(({ name, startTime, duration, detail }) => ({ name, startTime, duration, detail }));
    self.postMessage({
      id,
      result,
      timings,
      origin: performance.timeOrigin,
      sent: performance.now(),
    });
  } catch (error) {
    const message =
      error instanceof AppError
        ? error.message
        : /utf-8/i.test(String(error))
          ? "encodingError"
          : "analysisError";
    self.postMessage({ id, error: message });
  }
};

async function analyze({ config, file, sample, base, change }, progress) {
  const start = performance.now();
  const { sourceId, data } = await readInput(file, sample);
  measure("report.read", { start });
  progress(t("解析文件", "Parsing file"));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const delta =
    change &&
    !derived(change.item.key) &&
    sourceId &&
    base?.schema === reportSchema &&
    base.sourceId === sourceId &&
    base.zone === zone &&
    base.dnf === config.dnf;
  const options = analysisOptions(config, delta ? change : null);
  const init = performance.now();
  init_analysis(options, data, locale);
  measure("report.init", { start: init });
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
      throw new AppError([message, ...errors.map(diagnostic)].join("\n"));
    }
    const report = { errors, show, dnf, sourceId, zone, schema: reportSchema, config, groups: [] };
    let wasm = 0,
      parse = 0,
      longest = 0;
    let nextUpdate = 0;
    for (let i = 0; i < count; i++) {
      if (delta && !applies(change.item, base.groups[i])) continue;
      if (performance.now() >= nextUpdate) {
        progress(t(`分析第 ${i + 1} / ${count} 组`, `Analyzing session ${i + 1} / ${count}`));
        nextUpdate = performance.now() + 50;
      }
      const began = performance.now();
      const raw = delta ? report_delta(i) : report_session(i);
      let parsed = performance.now();
      wasm += parsed - began;
      const group = JSON.parse(raw);
      if (!delta) {
        const extra = analysisOptions(config, null, group);
        if (extra) {
          const extraStart = performance.now();
          parse += extraStart - parsed;
          const local = report_extra(i, extra);
          parsed = performance.now();
          wasm += parsed - extraStart;
          group.sections.push(...JSON.parse(local).sections);
        }
      }
      parse += performance.now() - parsed;
      longest = Math.max(longest, performance.now() - began);
      if (sample) {
        for (const section of group.sections) {
          if (section.kind === "pb")
            for (const row of section.rows) if (row.scr === omitted) row.scr = null;
        }
      }
      report.groups.push(group);
    }
    const result = delta
      ? report
      : localCalendar(normalizeSnapshot({ ...report, config: retained(config, report.groups) }));
    result.time = Math.round(performance.now() - start);
    measure(delta ? "report.delta" : "report.full", {
      start,
      detail: { wasm, parse, longest },
    });
    return { delta: Boolean(delta), report: result };
  } finally {
    clear_analysis();
  }
}
