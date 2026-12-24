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
import { diagnostic, locale, t } from "./locale.js";
import { reportFragment } from "./report.js";
import { analysisOptions } from "./series.js";
import { applies, beforeChange, mergeDelta, normalizeSnapshot, retained } from "./state.js";
import { localCalendar } from "./stats.js";

export function measure(name, options) {
  performance.clearMeasures(name);
  performance.measure(name, options);
}

export async function download(path, signal) {
  try {
    const response = await fetch(path, { signal });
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

export async function scrambles(file, sample, expected, id, end, size) {
  const { sourceId, data } = await readInput(file, sample);
  if (!sourceId || sourceId !== expected)
    throw new AppError(
      t("请重新选择原文件或重新分析。", "Select the original file or analyze again."),
    );
  await loadModule();
  return JSON.parse(window_scrambles(data, id, end, size));
}

export async function analyze(config, file, sample, base, change, progress) {
  const loading = performance.now();
  await loadModule();
  measure("report.module", { start: loading });
  const start = performance.now();
  const { sourceId, data } = await readInput(file, sample);
  measure("report.read", { start });
  progress(t("解析文件", "Parsing file"));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const delta =
    change &&
    !change.item.key.startsWith("sr") &&
    sourceId &&
    base?.schema === 1 &&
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
    const report = { errors, show, dnf, sourceId, zone, schema: 1, config, groups: [] };
    let wasm = 0,
      parse = 0,
      longest = 0;
    // Yield by time budget, including in background tabs without animation frames.
    let deadline = performance.now() + 12;
    for (let i = 0; i < count; i++) {
      if (delta && !applies(change.item, base.groups[i])) continue;
      progress(t(`分析第 ${i + 1} / ${count} 组`, `Analyzing session ${i + 1} / ${count}`));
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
      if (performance.now() >= deadline) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        deadline = performance.now() + 12;
      }
    }
    report.time = Math.round(performance.now() - start);
    measure(delta ? "report.delta" : "report.full", {
      start,
      detail: { wasm, parse, longest },
    });
    if (delta)
      return mergeDelta(beforeChange(base, change), report, config, change.kind, change.item);
    report.config = retained(config, report.groups);
    return localCalendar(normalizeSnapshot(report));
  } finally {
    clear_analysis();
  }
}
