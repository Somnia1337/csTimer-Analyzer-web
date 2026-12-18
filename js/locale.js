export const locales = {
  en: {
    title: "csTimer Analyzer",
    versions: "Versions",
    "earlier-versions": "earlier",
    "analysis-options": "Analysis Options",
    "default-options": "use default options",
    "cstimer-data": "csTimer Data",
    "example-file": "use example file",
    "example-file-loading": "Loading...",
    "no-upload": "Your data will not be uploaded.\nAll computations are done in your browser.",
    "waiting-for-file": "Waiting for data file selection...",
    outline: "Outline",
    "textarea-placeholder": "Enter your analysis options here...",
    noFile: "Select a csTimer file.",
    tooLarge: "The file exceeds 256 MiB.",
    invalidFileType: "Select a .txt file.",
    emptyOptions: "Enter analysis options.",
    encodingError: "The data file must use UTF-8 encoding.",
    readError: "Could not read the file. Select it again.",
    analysisError: "Analysis failed. Check the file and try again.",
    loadError: "Could not load the analysis module. Try again.",
    networkError: "Download failed. Check your connection and try again.",
    cacheError: "Report displayed but not saved. Refreshing may restore an earlier report.",
    restoreError: "Could not restore the previous report. You can still analyze a file.",
    preferenceError: "Settings could not be saved. Changes apply to this page only.",
    report: "Report",
    "report-example": "Report (example file)",
  },
  "zh-CN": {
    title: "csTimer 分析师",
    versions: "版本",
    "earlier-versions": "早期版本",
    "analysis-options": "分析选项",
    "default-options": "使用默认选项",
    "cstimer-data": "csTimer 数据",
    "example-file": "使用示例数据",
    "example-file-loading": "加载中...",
    "no-upload": "你的数据不会被上传\n浏览器完成所有计算",
    "waiting-for-file": "等待选择数据文件...",
    outline: "大纲",
    "textarea-placeholder": "输入你的分析选项...",
    noFile: "请选择 csTimer 数据文件。",
    tooLarge: "文件超过 256 MiB。",
    invalidFileType: "请选择 .txt 文件。",
    emptyOptions: "请输入分析选项。",
    encodingError: "请使用 UTF-8 编码的数据文件。",
    readError: "无法读取文件，请重新选择。",
    analysisError: "分析失败，请检查数据后重试。",
    loadError: "分析模块加载失败，请重试。",
    networkError: "下载失败，请检查网络后重试。",
    cacheError: "报告已显示，但未能保存。刷新后可能恢复较早的报告。",
    restoreError: "上次报告恢复失败，仍可选择文件进行分析。",
    preferenceError: "设置未能保存，本次更改仅在当前页面生效。",
    report: "分析报告",
    "report-example": "分析报告 (示例文件)",
  },
};

export const defaultOptions = {
  en: `# The options for analysis
# Comment starts with '#'

# Summary
summary

# Treat DNF records as OK
# (only for mean & average)
# dnfasok ### This is off by default ###

# PB histories
pbs(single)
pbs(mo3)

# Grouping charts
group(single, 500) # 500ms

# Trending charts
trend(ao12)
trend(ao100)

# Recent solves
recent(200) # 200 solves
recent(10%) # 10% solves
recent(2026-01-01) # start date
recent(2025-01-01, 2025-12-31) # date range

# Commented records
commented`,
  "zh-CN": `# 分析选项
# 注释以 '#' 开头

# 分组概览
summary

# 将 DNF 视作 OK
#（只对 mean 和 average 生效）
# dnfasok ### 默认关闭 ###

# 个人最佳成绩历史
pbs(single)
pbs(mo3)

# 直方图
group(single, 500) # 500毫秒

# 趋势图
trend(ao12)
trend(ao100)

# 最近记录
recent(200) # 200 次复原
recent(10%) # 10% 的复原
recent(2026-01-01) # 起始日期
recent(2025-01-01, 2025-12-31) # 日期范围

# 有注释的记录
commented`,
};

export let locale;
export let dictionary;

export function setLanguage(language) {
  locale = language?.trim().toLowerCase() === "en" ? "en" : "zh-CN";
  dictionary = locales[locale];
  document.documentElement.lang = locale;
  document.querySelectorAll("[i18n]").forEach((el) => {
    const text = dictionary[el.getAttribute("i18n")];
    if (el.tagName === "TEXTAREA") el.placeholder = text;
    else el.textContent = text;
  });
}
