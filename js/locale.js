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
    localOnly:
      "This report is only available in this tab. The previous report could not be loaded.",
    conflict: "Another tab saved a newer report. Your changes only apply here.",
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
    localOnly: "上次报告读取失败，当前示例仅在本页显示。",
    conflict: "另一页面已保存较新的报告，本次修改仅在本页生效。",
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
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}
export function t(zh, en) {
  return locale === "zh-CN" ? zh : en;
}

// Older snapshots contain already translated strings.
export function diagnostic(entry) {
  if (typeof entry === "string") return entry;
  const { code, id, rank, first, count } = entry;
  const session = `session${id}`;
  switch (code) {
    case "alias":
      return t(
        `${entry.key} 与 ${entry.kept} 编号相同，已跳过 ${entry.key} 的 ${count} 条记录，保留 ${entry.kept}。`,
        `Skipped ${entry.key} (${count} records). Kept ${entry.kept} for the same session ID.`,
      );
    case "session":
      return t(
        `${session} 不是记录数组，已跳过。`,
        `${session} skipped. Expected an array of records.`,
      );
    case "rank":
      return t(
        `${session} 的编号缺失、无效或重复，使用编号 ${rank}。`,
        `${session} has a missing, invalid or duplicate rank. Using rank ${rank}.`,
      );
    case "undated":
      return t(
        `${session} 已保留 ${count} 条无日期记录，按日期统计时不计入。`,
        `${session} kept ${count} undated solve(s). Date-based statistics exclude them.`,
      );
    case "date":
      return t(
        `${session} 的日期缺失或无效，已使用有效记录的日期范围。`,
        `${session} has missing or invalid dates. Using dates from valid records.`,
      );
  }
  const reason =
    code === "error.time"
      ? t("用时无效或加罚后溢出", "Invalid time or penalty overflow")
      : code === "error.epoch"
        ? t("时间戳无效", "Invalid timestamp")
        : t("记录格式或罚时标记无效", "Invalid record format or penalty");
  return t(
    `${session} 跳过 ${count} 条记录，首条为源文件第 ${first} 条（${reason}）。`,
    `${session} skipped ${count} record(s), starting at source record #${first}. ${reason}.`,
  );
}
