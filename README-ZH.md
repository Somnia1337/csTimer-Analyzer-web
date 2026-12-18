[English](README.md) | 中文

## [csTimer 分析师(网页版)](https://somnia1337.github.io/csTimer-Analyzer-web/)

[csTimer 分析师](https://github.com/Somnia1337/csTimer-Analyzer) 的网页版，利用强大的 [WebAssembly](https://developer.mozilla.org/zh-CN/docs/WebAssembly) 和 [Rust](https://www.rust-lang.org/zh-CN) 工具链实现。

<div align=center>
  <img src="assets/csTimer-Analyzer-ZH.png">
</div>

功能特点：

- **安全**。你的数据将不会被上传，一切计算都由你的浏览器完成（托 WebAssembly 的福）。
- **快速**。能够在一秒内读取并分析数千条记录。
- **可配置**。分析器从网页的输入框读取配置，非常简单易用。
- **灵活**。分析器生成并渲染一个 Markdown 文件作为分析报告，你可以立即在浏览器中阅读报告。

### 使用方法

1. 访问 [csTimer](https://www.cstimer.net/)，点击“导出”按钮，然后点击“导出到文件”。一个名为 `cstimer_YYYYMMDD_hhmmss.txt` 的数据文件将会下载到本地。
2. 打开 [csTimer 分析师(网页版)](https://somnia1337.github.io/csTimer-Analyzer-web/)，在输入框中编写你的分析选项，配置教程见下文。
3. 选择刚才下载的 `.txt` 文件（最大 256 MiB），浏览器将自动开始分析，随后展示分析报告。

你也可以点击“使用示例数据”试试自己的分析选项。如果选项有误，报告会标出行号并说明原因。遇到无效记录时，分析器会跳过这些记录，并告诉你跳过了多少条。

刷新网页会恢复上次成功保存的分析报告。查看文档或下一次分析失败都不会覆盖它。切换语言会影响网页和之后生成的报告。如果想用另一种语言阅读当前报告，重新选择文件即可。

### 分析选项

分析器会从输入框读取分析选项，以下是配置说明。

- `summary` 展示分组概览，包括最好和最差的时间、平均值、去头去尾平均值，以及 `+2` 和 `DNF` 的次数。无法计算的结果用 `—` 表示。
- `dnfasok` 在计算 mean 和 average 时使用 DNF 记录的实际用时，DNF 次数不变。请搭配至少一个能生成报告的选项使用，例如 `summary`。
- `stats`：统计的指标，从以下选项中选择一个：
  - `single`：单次成绩
  - `mo{n}`：`n` 次平均成绩
  - `ao{n}` 表示去掉最快和最慢的各 5%（分别向上取整）后计算平均值。至少需要 3 次成绩。`ao1` 是 `single` 的别名。计算两次成绩的平均值请用 `mo2`。
- `pbs(stats)`：指标 `stats` 的个人最佳成绩的历史记录。
- `group(stats, millis)`：将指标 `stats` 以 `millis` 毫秒为间隔进行分组，生成直方图。
  - 将 `millis` 设为 `0` 可自动选取间隔。如果直方图分段过密，请增大间隔或填 `0`。
- `trend(stats)`：跟踪指标 `stats` 的趋势，生成趋势图。
- `recent` 展示每个分组中指定范围内的成绩概览。日期按你的本地时间计算。
  - `recent(200)` 统计最近 200 次复原。
  - `recent(10%)` 统计最近 10% 的复原，次数向上取整。百分比可填 1 到 99 的整数。
  - `recent(2026-01-01)` 统计从 2026 年 1 月 1 日起的复原，包含当天。
  - `recent(2025-01-01, 2025-12-31)` 统计两个日期之间的复原，包含起止两天。
- `commented`：筛选有注释的记录（如果你在跳 O / 跳 P 时写注释，这可能有帮助）。

下面是分析选项的实际示例。

```text
# 分析选项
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
commented
```

### 测试

- 运行 `cargo test` 测试分析器。
- 运行 `just build` 重新构建 wasm 包，再运行 `node --test tests/test_wasm.mjs` 测试该包。
- 安装 Playwright 和 Chromium 后，运行 `node --test tests/test_web.cjs` 测试网页版。
