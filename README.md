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
2. Open [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/). The example loads automatically on your first visit. You can import a file while it loads. Cancelling the file picker keeps the example.
3. Click "Import" and select or drop the `.txt` file you downloaded (up to 256 MiB). Open “View diagnostics” to see why records were skipped, how many were skipped and where the first one occurred in its source session. Charts number valid records only.

Solves with missing scrambles or comments are kept. Solves without a date still count toward session statistics, PBs and Recent ranges by count or percentage. Practice days and date ranges use only dated solves. Reimport the original file to recover solves skipped by an older version.

Click the session name and type `#01` to find session 1. Use the arrow keys and Enter to select a session. Click a missing average in Trends to inspect its window, or click a PB chart to open the record that set the best time.

Click "+" next to the statistics in Trends, Distribution or PB history to add one. Select a tag and click it again to edit or delete it. On a touchscreen, swipe the tags horizontally. The “+” stays on the right. With a mouse, hover over a tag and click “×” to remove it directly.

New statistics apply to all sessions by default. Select “This session only” to add a tag with a dotted underline for the current session. Its scope is fixed when created. On import, a session-only tag is kept only if both the displayed session number and name match.

The line on the right of a trend chart shows the session mean for singles and mo, or the trimmed average for ao. Zooming in on the last 100 or 500 solves keeps the same reference. Success rates and trends without a valid reference have no line.

In Distribution, three lines divide valid solves or windows into quarters by count. Hover over or tap a line to see the 25th, 50th or 75th percentile. Tab through P25, P50 and P75 below the chart to highlight each line. Press Esc to exit. The analyzer sorts the exact times. When a cut falls between two results, it averages them and rounds to the nearest millisecond.

In Recent, click “+ Add range” above the list to add a range by solve count, percentage or date. “Latest” keeps the start date fixed. Choose “Rolling” to include the last 7 or 30 calendar days through each session’s latest practice day. Both dates move when you import newer solves. New ranges appear at the top.

Hover over a range and click “Edit” to change or delete it. Drag the handle on the right to reorder ranges, or focus it and use the up and down arrow keys. Touchscreens show these controls by default. The report saves your order. Shared ranges follow the same order in every session.

In Recent, click “Compare previous” to compare two consecutive ranges without overlap. Percentages use the same solve count for both ranges. Above 50%, the ranges always overlap, so only single-range statistics are available. Date ranges use the same number of calendar days. If solve numbers are not consecutive, the comparison shows dates and actual solve counts. Median and P90 use successful solves only. Sub 15 counts successful solves strictly under 15 seconds as a share of all attempts.

Trends includes a rolling success rate over the last 12 attempts by default. Choose “+” and “Success” to add another window, initially set to 50 attempts. OK and +2 count as successes. DNFs count toward the window regardless of the DNF timing setting.

In PB history, expand an ao or mo record to inspect its solves and any trimmed results. “Locate in Trends” jumps to the last solve in the window and falls back to singles without adding a statistic. After reloading, select the original file again to view the window’s scrambles.

Tap the chart to pin a point and enter a number to jump to it. Use − / + or the arrow keys to step through points, Home / End to reach either end, and Esc or a tap outside to exit.

Click “Export” in the upper right to choose what to share.

- HTML reports include the current session by default. Select additional sessions as needed. Session names and individual results are included. Comments and scrambles are off by default. Clearing “Dates and times” also removes date-based Recent ranges. Creating the file may require a connection to load the viewer and example scrambles. Open it offline in a modern browser to switch statistics, inspect details and compare ranges. The report is read-only.
- PNG images use the current Trends, Distribution or PB history chart. Choose the statistic and range first, and pin a reading if desired. Choose 16:9 (2560 × 1440) or 4:3 (2400 × 1800). Select a theme and edit or hide the signature, then preview the image and click “Download”.

In Comments, combine text or scramble search with an OK, +2 or DNF filter. Only solves with comments are included. Expand a record and select “Locate in Trends”. “Back to comments” restores the search, filter, page and focus. Changing pages moves focus to the first comment on the new page. Press Enter to expand it.

Click the value beside a slider to enter a number. Undo restores the last removed statistic in its original scope until you reload, recalculate, add or edit a statistic.

Click Cancel or close the active dialog to interrupt analysis and keep the previous report. Once saving begins, cancellation is unavailable.

When several session keys share an ID, the analyzer prefers the canonical key (such as `session1`) if it contains valid records. If it is missing or has no valid records, the analyzer can recover an alias such as `session01`. Diagnostics list the conflicting keys skipped and their record counts.

Solve numbers, PBs and Recent ranges by count or percentage follow export order. Times marked +2 in solve details already include the penalty. The report flags out-of-order timestamps. The overview shows the earliest and latest solve dates in the session. PNG dates cover only the selected range. Reloading after a time zone change recalculates practice days and date ranges in your current time zone. Older reports with missing data may require a new analysis.

Reloading the page restores the last successfully saved report and its statistics, even if you opened the docs or the next analysis failed. The browser does not save your original file. Select it again to add or edit statistics that require recalculation after a reload. You can adjust success rate windows and rolling date ranges directly if the report includes single times.

If the file or example has changed, compare the session and solve counts before replacing your report. If another tab has saved a newer report, editing statistics in the old tab only changes that page. Click “Load latest report” to see the newer report. If saving fails, a notice stays next to the filename. Click “Export report” before reloading to keep a copy.

The example includes every session and the scrambles used in the default report. Expanding a custom PB may download the remaining scrambles for that session. You can retry if the download fails. Local imports use the scrambles in your file.

### Updating the example and offline viewer

After changing `example.txt` or the default statistics, run `just example` to regenerate `assets/example/`. Run `node tools/example.mjs --check` to verify the default report, scrambles and generated files.

Run `npm ci` first. After changing viewer dependencies or the page version, run `just viewer` to generate `assets/viewer.js`. The app fetches this file only when saving an HTML report. `just build` builds Wasm, the example and the viewer. Deploy `index.html`, `assets/`, `css/`, `js/` and `pkg/` together.

### Tests

Verified with Rust 1.101.0, Node.js 26.15.1, Playwright 1.66.1 and Chromium 159.

- Run `just check-core` to check Rust formatting, Clippy, the analyzer, Wasm, report state and example files. After changing Rust code or the default statistics, run `just build` first to update the Wasm package and example.
- Run `npm ci` to install the locked development dependencies. Run `npx playwright install chromium` or set `CHROMIUM_PATH` to a local Chromium-compatible browser executable. Run `just check` to include browser tests.
- Run `npx biome check .` to check formatting and lint the web source, tools and tests.
- Run `node --test tests/test_web.cjs` for browser tests alone. They load the app from local files and cover both languages, desktop and touch controls, chart rendering and report recovery. No server is required.
- Run `node tools/benchmark.mjs` to compare 50,000 and 250,000 solves in one or ten sessions. Each case runs once to warm up and three times for measurement. The table shows background analysis, longest session, transfer (including array repacking), cache save, rendering and total time in milliseconds.
