import { AppError } from "./error-handler.js";
import { locale } from "./locale.js";
import { beforeChange, mergeDelta } from "./state.js";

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
  const { reportFragment } = await import("./report.js");
  return reportFragment(await request({ operation: "markdown", file }));
}

export function scrambles(...args) {
  return request({ operation: "scrambles", args });
}

// Each task owns its worker until completion. Only reuse an idle Wasm instance.
let idle,
  sequence = 0;
function request(payload, signal, progress) {
  signal?.throwIfAborted();
  const id = ++sequence;
  const worker =
    idle ?? new Worker(new URL("./analysis-worker.js", import.meta.url), { type: "module" });
  idle = null;
  return new Promise((resolve, reject) => {
    function finish(error, result) {
      signal?.removeEventListener("abort", abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (error || idle) worker.terminate();
      else idle = worker;
      if (error) reject(error);
      else resolve(result);
    }
    const abort = () => finish(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    worker.onerror = worker.onmessageerror = () => finish(new AppError("loadError"));
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      if (data.error) return finish(new AppError(data.error));
      if (data.text) {
        try {
          progress(data.text);
        } catch (error) {
          finish(error);
        }
        return;
      }
      if (progress) {
        const offset = data.origin - performance.timeOrigin;
        // Chromium deserializes worker arrays as holey. Repack the dense solve
        // columns before IndexedDB serializes them again (see tools/benchmark.mjs).
        for (const group of data.result.report.groups) {
          if (group.dates) group.dates = group.dates.map((value) => value);
          if (group.singles) group.singles = group.singles.map((value) => value);
          for (const section of group.sections)
            if (section.values) section.values = section.values.map((value) => value);
        }
        measure("report.transfer", { start: Math.max(0, offset + data.sent) });
        for (const { name, startTime, duration, detail } of data.timings)
          measure(name, { start: Math.max(0, offset + startTime), duration, detail });
      }
      finish(null, data.result);
    };
    try {
      worker.postMessage({ ...payload, id, language: locale });
    } catch (error) {
      finish(error);
    }
  });
}

export async function analyze(config, file, sample, base, change, progress, signal) {
  // A delta needs scope identities, never the existing solve vectors.
  const previous = change &&
    base && {
      schema: base.schema,
      sourceId: base.sourceId,
      zone: base.zone,
      dnf: base.dnf,
      groups: base.groups.map(({ name, rank }) => ({ name, rank })),
    };
  const { delta, report } = await request(
    { operation: "analyze", config, file, sample, base: previous, change },
    signal,
    progress,
  );
  return delta
    ? mergeDelta(beforeChange(base, change), report, config, change.kind, change.item)
    : report;
}
