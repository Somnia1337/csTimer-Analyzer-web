import { render_markdown } from "../pkg/cstimer_analyzer_web.js";
import { analyze, loadModule } from "./analyze.js";
import { CONFIG } from "./constants.js";
import { loadReport, readPreference, saveReport, writePreference } from "./db.js";
import { AppError, clearError, handleError } from "./error-handler.js";
import { defaultOptions, dictionary, locale, setLanguage } from "./locale.js";
import { initNavigator } from "./navigator.js";
import { reportFragment } from "./report.js";
import { scrollInto, validateFile } from "./ui-manager.js";

async function download(path) {
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.blob();
  } catch (error) {
    throw new AppError("networkError", error);
  }
}

export function start() {
  const content = document.getElementById("markdown-content");
  const label = document.getElementById("file2-label");
  const header = document.getElementById("navigator-header");
  const input = document.getElementById("file2");
  const options = document.getElementById("options");
  const example = document.getElementById("use-example");
  const updateNavigator = initNavigator(content);
  const { OPTIONS_KEY, LOCALE_KEY } = CONFIG.STORAGE;
  let customOptions = readPreference(OPTIONS_KEY);
  options.value = customOptions ?? defaultOptions[locale];

  function setPreference(key, value) {
    if (!writePreference(key, value)) handleError(new AppError("preferenceError"));
  }
  options.addEventListener("input", () => {
    customOptions = options.value;
    setPreference(OPTIONS_KEY, customOptions);
  });
  document.getElementById("reset-options").addEventListener("click", () => {
    customOptions = null;
    options.value = defaultOptions[locale];
    setPreference(OPTIONS_KEY, null);
  });

  // User actions own the pane immediately, even if IndexedDB is still opening.
  let restoring = true;
  let queue = Promise.resolve();
  function enqueue(task, changesContent = true) {
    if (changesContent) restoring = false;
    queue = queue
      .then(() => {
        clearError();
        return task();
      })
      .catch(handleError);
    return queue;
  }

  function show(fragment, name, title, language) {
    content.replaceChildren(fragment);
    content.lang = language;
    label.textContent = name;
    header.removeAttribute("i18n");
    header.textContent = title;
  }

  async function restore() {
    const saved = await loadReport();
    if (!restoring || !saved) return;
    // Legacy caches could contain documentation or diagnostics. Their
    // separately stored file labels cannot reliably identify the report.
    const snapshot =
      typeof saved === "string"
        ? { parts: [saved], label: dictionary.report, title: dictionary.report, locale }
        : saved;
    const fragment = document.createDocumentFragment();
    for (const part of snapshot.parts) {
      const html = part instanceof Blob ? await part.text() : part;
      if (!restoring) return;
      fragment.append(reportFragment(html));
    }
    if (!fragment.querySelector('a[id^="session"]')) return;
    show(fragment, snapshot.label, snapshot.title, snapshot.locale);
    updateNavigator();
  }
  restore().catch((error) => {
    if (restoring) handleError(new AppError("restoreError", error));
  });

  document.getElementById("locale-button").addEventListener("click", () => {
    // Language changes affect the controls and future analyses, not saved text.
    enqueue(() => {
      setLanguage(locale === "zh-CN" ? "en" : "zh-CN");
      if (customOptions === null) options.value = defaultOptions[locale];
      setPreference(LOCALE_KEY, locale);
    }, false);
  });

  function docs(id, title, path) {
    document.getElementById(id).addEventListener("click", () =>
      enqueue(async () => {
        const file = await download(path());
        await loadModule();
        show(reportFragment(render_markdown(await file.text())), title, title, locale);
        updateNavigator();
        scrollInto(content);
      }),
    );
  }
  docs("readme-button", "README", () => (locale === "zh-CN" ? "./README-ZH.md" : "./README.md"));
  docs("changelog-button", "Changelog", () => "./docs/CHANGELOG.md");
  docs("feedback-button", "Feedback", () => "./docs/feedback.md");
  document.getElementById("github-button").addEventListener("click", () => {
    window.open("https://github.com/Somnia1337/csTimer-Analyzer-web", "_blank", "noopener");
  });

  async function run(file, text, title) {
    validateFile(file);
    const parts = [];
    let cacheError;
    let first = true;
    const success = await analyze(text, file, (html, aborted) => {
      const fragment = reportFragment(html);
      if (aborted) {
        for (const link of fragment.querySelectorAll('a[href^="#session"]')) {
          link.replaceWith(...link.childNodes);
        }
      }
      if (first) {
        first = false;
        updateNavigator(true);
        show(fragment, file.name, title, locale);
        scrollInto(content);
      } else {
        content.append(fragment);
      }
      // Keep large chart sections outside the JS heap. Never serialize the
      // whole live DOM or bypass the allowlist when restoring a cached part.
      if (!aborted && !cacheError) {
        try {
          parts.push(html.length > 256 * 1024 ? new Blob([html]) : html);
        } catch (error) {
          cacheError = error;
        }
      }
    });
    updateNavigator();
    if (!success) return;
    try {
      if (cacheError) throw cacheError;
      await saveReport({ label: file.name, title, locale, parts });
    } catch (error) {
      handleError(new AppError("cacheError", error));
    }
  }

  function queueFile() {
    const file = input.files[0];
    const text = options.value;
    return enqueue(() => run(file, text, dictionary.report));
  }
  input.addEventListener("click", () => {
    input.value = "";
  });
  input.addEventListener("change", () => {
    if (input.files.length) queueFile();
  });
  window.run = queueFile;

  example.addEventListener("click", () => {
    const text = options.value;
    enqueue(async () => {
      example.disabled = true;
      example.textContent = dictionary["example-file-loading"];
      try {
        const file = new File([await download("./example.txt")], "example.txt");
        await run(file, text, dictionary["report-example"]);
      } finally {
        example.textContent = dictionary["example-file"];
        example.disabled = false;
      }
    });
  });
}
