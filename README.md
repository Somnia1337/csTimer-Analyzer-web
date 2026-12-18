English | [中文](README-ZH.md)

## [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/)

The web app for [csTimer-Analyzer](https://github.com/Somnia1337/csTimer-Analyzer), leveraging the power of [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) and the [Rust](https://www.rust-lang.org) toolchain.

<div align=center>
  <img src="assets/report.png" alt="Session summary and ao100 trend for the example file">
</div>

Features:

- **SECURE**. Your data will not be uploaded, all computations are done in your browser(thanks to WebAssembly).
- **FAST**. It can read and analyze thousands of records in under a second.
- **CONFIGURABLE**. Add or remove statistics directly in Trends, Distribution, PB history and Recent.
- **FLEXIBLE**. Click the session name to search or switch sessions. Hover or slide over a trend, distribution or PB chart to see the values.

### Usage

1. Go to [csTimer](https://www.cstimer.net/), click on the "EXPORT" button, then click "Export to file". A data file named `cstimer_YYYYMMDD_hhmmss.txt` should be downloaded.
2. Open [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/). The example opens automatically on your first visit.
3. Click "Import" and select or drop the `.txt` file you downloaded (up to 256 MiB). The analyzer skips invalid records and tells you how many it skipped.

Click "+" next to the statistics in Trends, Distribution, PB history or Recent to add one. Hover over a statistic and click "×" to remove it. On a touch screen, tap "×" directly. Changes apply to all sessions.

In Recent, add a range by solve count, percentage or date. Select “Latest” to include solves through the last record of each session. Click a range to move its summary to the top for comparison.

Reloading the page restores the last successfully saved report and its statistics, even if you opened the docs or the next analysis failed. The browser does not save your original file. Select it again to add a statistic after a reload.

### Tests

- Run `cargo test` to test the analyzer.
- Run `just build` to rebuild the wasm package, then `node --test tests/test_wasm.mjs` to test it.
- With Playwright and Chromium installed, run `node --test tests/test_web.cjs` to test the web app.
