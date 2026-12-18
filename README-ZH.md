[English](README.md) | 中文

## [csTimer 分析师(网页版)](https://somnia1337.github.io/csTimer-Analyzer-web/)

[csTimer 分析师](https://github.com/Somnia1337/csTimer-Analyzer) 的网页版，利用强大的 [WebAssembly](https://developer.mozilla.org/zh-CN/docs/WebAssembly) 和 [Rust](https://www.rust-lang.org/zh-CN) 工具链实现。

<div align=center>
  <img src="assets/report-ZH.png" alt="示例数据的分组概览与 ao100 趋势图">
</div>

功能特点：

- **安全**。你的数据将不会被上传，一切计算都由你的浏览器完成（托 WebAssembly 的福）。
- **快速**。能够在一秒内读取并分析数千条记录。
- **可配置**。在趋势、分布、PB 历史和近期中直接增删统计口径。
- **灵活**。点击分组名可以搜索和切换分组。在趋势图、直方图和个人最佳成绩图上滑动，即可查看具体数值。

### 使用方法

1. 访问 [csTimer](https://www.cstimer.net/)，点击“导出”按钮，然后点击“导出到文件”。一个名为 `cstimer_YYYYMMDD_hhmmss.txt` 的数据文件将会下载到本地。
2. 打开 [csTimer 分析师(网页版)](https://somnia1337.github.io/csTimer-Analyzer-web/)，首次打开会自动展示示例数据。
3. 点击“导入文件”，选择或拖入刚才下载的 `.txt` 文件（最大 256 MiB）。浏览器会自动开始分析，跳过无效记录并显示跳过的条数。

趋势、分布、PB 历史和近期中的“＋”可以添加统计口径。将鼠标移到标签上，点击右上角的“×”即可删除。触屏设备上直接点击“×”即可。更改会应用到所有分组。

在“近期”中，可以按次数、比例或起止日期添加范围。选择“最新”会统计到各分组最后一次复原。点击标签可将对应结果移到首位，方便与其他范围对比。

刷新网页会恢复上次成功保存的分析报告和标签。查看文档或下一次分析失败都不会覆盖它。浏览器不保存原文件，刷新后为本地报告新增口径时，请再次选择原文件。

### 测试

- 运行 `cargo test` 测试分析器。
- 运行 `just build` 重新构建 wasm 包，再运行 `node --test tests/test_wasm.mjs` 测试该包。
- 安装 Playwright 和 Chromium 后，运行 `node --test tests/test_web.cjs` 测试网页版。
