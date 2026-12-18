import init, {
  analysis_info,
  analyze_nth_session,
  clear_analysis,
  get_session_count,
  get_timings,
  init_analysis,
  render_markdown,
} from "../pkg/cstimer_analyzer_web.js";
import { CONFIG } from "./constants.js";
import { AppError } from "./error-handler.js";
import { locale } from "./locale.js";

let canvas;

function getCanvas() {
  if (!canvas) {
    canvas = document.createElement("canvas");
    canvas.width = CONFIG.CANVAS.WIDTH;
    canvas.height = CONFIG.CANVAS.HEIGHT;
  }
  return canvas;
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
  init_analysis(new TextEncoder().encode(options), data, getCanvas(), locale);
}

export async function analyze(options, file, append) {
  if (!options.trim()) throw new AppError("emptyOptions");
  await loadModule();
  await initialize(file, options);
  try {
    const count = get_session_count();
    append(render_markdown(analysis_info()), count === 0);
    if (!count) return false;

    // Yield by time budget, including in background tabs without animation frames.
    let deadline = performance.now() + 12;
    for (let i = 0; i < count; i++) {
      append(render_markdown(analyze_nth_session(i)));
      if (performance.now() >= deadline) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        deadline = performance.now() + 12;
      }
    }
    append(render_markdown(get_timings()));
    return true;
  } finally {
    clear_analysis();
  }
}
