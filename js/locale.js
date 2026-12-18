export const locales = {
  en: {
    title: "csTimer Analyzer",
    noFile: "Select a csTimer file.",
    tooLarge: "The file exceeds 256 MiB.",
    invalidFileType: "Select a .txt file.",
    encodingError: "The data file must use UTF-8 encoding.",
    readError: "Could not read the file. Select it again.",
    analysisError: "Analysis failed. Check the file and try again.",
    loadError: "Could not load the analysis module. Try again.",
    networkError: "Download failed. Check your connection and try again.",
    cacheError: "Report displayed but not saved. Refreshing may restore an earlier report.",
    restoreError: "Could not restore the previous report. You can still analyze a file.",
    preferenceError: "Settings could not be saved. Changes apply to this page only.",
    report: "Report",
  },
  "zh-CN": {
    title: "csTimer 分析师",
    noFile: "请选择 csTimer 数据文件。",
    tooLarge: "文件超过 256 MiB。",
    invalidFileType: "请选择 .txt 文件。",
    encodingError: "请使用 UTF-8 编码的数据文件。",
    readError: "无法读取文件，请重新选择。",
    analysisError: "分析失败，请检查数据后重试。",
    loadError: "分析模块加载失败，请重试。",
    networkError: "下载失败，请检查网络后重试。",
    cacheError: "报告已显示，但未能保存。刷新后可能恢复较早的报告。",
    restoreError: "上次报告恢复失败，仍可选择文件进行分析。",
    preferenceError: "设置未能保存，本次更改仅在当前页面生效。",
    report: "分析报告",
  },
};

export let locale;
export let dictionary;

export function setLanguage(language) {
  locale = language?.trim().toLowerCase() === "en" ? "en" : "zh-CN";
  dictionary = locales[locale];
  document.documentElement.lang = locale;
}
export function t(zh, en) {
  return locale === "zh-CN" ? zh : en;
}
