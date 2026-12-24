English | [中文](README-ZH.md)

## [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/)

The web app for [csTimer-Analyzer](https://github.com/Somnia1337/csTimer-Analyzer), leveraging the power of [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) and the [Rust](https://www.rust-lang.org) toolchain.

<div align=center>
  <img src="assets/report.png" alt="Session summary and ao100 trend for the example file">
</div>

Features:

- **SECURE**. Your data will not be uploaded, all computations are done in your browser(thanks to WebAssembly).
- **FAST**. It can read and analyze thousands of records in under a second.
- **CONFIGURABLE**. Add, edit or remove statistics directly in Trends, Distribution, PB history and Recent.
- **FLEXIBLE**. Click the session name to search or switch sessions. Hover or slide over a trend, distribution or PB chart to see the values.

### Usage

1. Go to [csTimer](https://www.cstimer.net/), click on the "EXPORT" button, then click "Export to file". A data file named `cstimer_YYYYMMDD_hhmmss.txt` should be downloaded.
2. Open [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/). The example opens automatically on your first visit.
3. Click "Import" and select or drop the `.txt` file you downloaded (up to 256 MiB). Open “View diagnostics” to see why records were skipped, how many were skipped and where the first one occurred in its source session. Charts number valid records only.

Click the session name and type `#01` to find session 1. Use the arrow keys and Enter to select a session. Click a missing average in Trends to inspect its window, or click a PB chart to open the record that set the best time.

Click "+" next to the statistics in Trends, Distribution or PB history to add one. Select a tag and click it again to edit or delete it. You can also click “×” to remove it directly.

New statistics apply to all sessions by default. Select “This session only” to add a tag with a dotted underline for the current session. Its scope is fixed when created. On import, a session-only tag is kept only if both the displayed session number and name match.

The line on the right of a trend chart shows the session mean for singles and mo, or the trimmed average for ao. Zooming in on the last 100 or 500 solves keeps the same reference. Success rates and trends without a valid reference have no line.

In Distribution, three lines divide valid solves or windows into quarters by count. Hover over or tap a line to see the 25th, 50th or 75th percentile. The analyzer sorts the exact times. When a cut falls between two results, it averages them and rounds to the nearest millisecond.

In Recent, click “+ Add range” above the list to add a range by solve count, percentage or date. Select “Latest” to include solves through the last record of each session. New ranges appear at the top.

Hover over a range and click “Edit” to change or delete it. Drag the handle on the right to reorder ranges, or focus it and use the up and down arrow keys. Touchscreens show these controls by default. The report saves your order. Shared ranges follow the same order in every session.

In Recent, click “Compare previous” to compare two consecutive ranges without overlap. Percentages use the same solve count for both ranges. Dates use the same number of calendar days. Median and P90 use successful solves only. Sub 15 counts successful solves strictly under 15 seconds as a share of all attempts.

Trends includes a rolling success rate over the last 12 attempts by default. Choose “+” and “Success” to add another window, initially set to 50 attempts. OK and +2 count as successes. DNFs count toward the window regardless of the DNF timing setting.

In PB history, expand an ao or mo record to inspect its solves and any trimmed results. “Locate in Trends” jumps to the last solve in the window and falls back to singles without adding a statistic. After reloading, select the original file again to view the window’s scrambles.

Tap the chart to pin a point and enter a number to jump to it. Use − / + or the arrow keys to step through points, Home / End to reach either end, and Esc or a tap outside to exit.

Click the value beside a slider to enter a number. Undo restores the last removed statistic in its original scope until you reload, recalculate, add or edit a statistic.

For longer analyses, click Cancel or close the active dialog to stop after the current session. Once saving begins, cancellation is unavailable.

Solve numbers, PBs and Recent ranges by count or percentage follow export order. The report flags out-of-order timestamps. Reloading after a time zone change recalculates practice days and date ranges in your current time zone. Older reports with missing data may require a new analysis.

Reloading the page restores the last successfully saved report and its statistics, even if you opened the docs or the next analysis failed. The browser does not save your original file. Select it again to add or edit statistics that require recalculation after a reload. You can adjust success rate windows directly if the report includes single times.

If the file or example has changed, compare the session and solve counts before replacing your report. If another tab has saved a newer report, editing statistics in the old tab only changes that page. Click “Load latest report” to see the newer report.

The example includes every session and the scrambles used in the default report. Expanding a custom PB may download the remaining scrambles for that session. You can retry if the download fails. Local imports use the scrambles in your file.

### Updating the example

After changing `example.txt` or the default statistics, run `just example` to regenerate `assets/example/`. Run `node tools/example.mjs --check` to verify the default report, scrambles and generated files. Deploy `assets/example/`, `js/` and `pkg/` together. `just build` also regenerates the example after building Wasm.

### Tests

- Run `just check-core` to check Rust formatting, Clippy, the analyzer, Wasm, report state and example files. After changing Rust code or the default statistics, run `just build` first to update the Wasm package and example.
- With Playwright and Chromium installed, run `just check` to include browser tests. Set `CHROMIUM_PATH` to use a local Chromium-compatible browser executable.
- Run `node --test tests/test_web.cjs` for browser tests alone. They load the app from local files and cover both languages, desktop and touch controls, chart rendering and report recovery. No server is required.
