English | [中文](README-ZH.md)

## [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/)

The web app for [csTimer-Analyzer](https://github.com/Somnia1337/csTimer-Analyzer), leveraging the power of [WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly) and the [Rust](https://www.rust-lang.org) toolchain.

<div align=center>
  <img src="assets/csTimer-Analyzer.png">
</div>

Features:

- **SECURE**. Your data will not be uploaded, all computations are done in your browser(thanks to WebAssembly).
- **FAST**. It can read and analyze thousands of records in under a second.
- **CONFIGURABLE**. The analyzer reads your configuration from the web app's textarea, making it simple to use.
- **FLEXIBLE**. It generates and renders a markdown document as the analysis report, so you can read it right in your browser.

### Usage

1. Go to [csTimer](https://www.cstimer.net/), click on the "EXPORT" button, then click "Export to file". A data file named `cstimer_YYYYMMDD_hhmmss.txt` should be downloaded.
2. Open [csTimer-Analyzer-web](https://somnia1337.github.io/csTimer-Analyzer-web/), write your analysis options in the textarea, see below for configuration tutorials.
3. Select the `.txt` file you just downloaded (up to 256 MiB). Your browser will analyze it automatically and show the report.

You can also click "use example file" to try out your options. If an option is invalid, the report shows the line number and what went wrong. The analyzer skips invalid records and tells you how many it skipped.

Reloading the page restores the last successfully saved report, even if you opened the docs or the next analysis failed. Switching languages changes the webpage and future reports. To read the current report in another language, select the file again.

### Analysis Options

The analyzer reads your options from the textarea, here's how to write it.

- `summary` shows the best and worst times, mean, average and counts of `+2`s and `DNF`s in a session. A dash (`—`) means the result is unavailable.
- `dnfasok` uses the recorded times of DNFs when calculating means and averages. The DNF count stays the same. Use it with at least one of the options that generate a report, e.g. `summary`.
- `stats`: The metric of statistics, choose one of these:
  - `single`: single solves
  - `mo{n}`: mean of `n` solves
  - `ao{n}` trims the fastest and slowest 5% of the solves (rounded up on each side) and averages the remaining times. Use at least 3 solves. `ao1` is an alias for `single`. For the mean of 2 solves, use `mo2`.
- `pbs(stats)`: Tracks your personal best history for `stats` over time.
- `group(stats, millis)`: Groups `stats` into intervals of `millis` milliseconds, producing a histogram.
  - Use `0` to let the analyzer pick an interval. If there are too many groups to fit on the chart, try a larger interval or `0`.
- `trend(stats)`: Tracks the trend of `stats`, generating a trend chart.
- `recent` shows a summary of selected solves in each session. Dates use your local time.
  - `recent(200)` takes the last 200 solves.
  - `recent(10%)` takes the last 10% of the solves, rounding the count up. Use a whole percentage from 1 to 99.
  - `recent(2026-01-01)` includes solves on or after Jan. 1, 2026.
  - `recent(2025-01-01, 2025-12-31)` includes both dates and all solves in between.
- `commented` lists solves with a comment (maybe useful if you comment when skipping OLL/PLL).

Check below for a real example of options.

```text
# The options for analysis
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
commented
```

### Tests

- Run `cargo test` to test the analyzer.
- Run `just build` to rebuild the wasm package, then `node --test tests/test_wasm.mjs` to test it.
- With Playwright and Chromium installed, run `node --test tests/test_web.cjs` to test the web app.
