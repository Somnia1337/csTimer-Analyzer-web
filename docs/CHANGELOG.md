# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.19.1] - 2026-12-31

### Fixed

- Keep numeric session names when the display order changes.
- Accept millisecond values affected by floating-point conversion and keep solves with missing scrambles, comments or dates. Date-based statistics use only dated solves.
- Avoid duplicate date warnings when csTimer stores the first and last solves of an out-of-order session.

## [0.19.0] - 2026-12-31

### Added

- Compare rolling 7-day and 30-day ranges through each session’s last practice day.
- Filter comments by solve status. Locate a solve in Trends and return to the same comment, page and filters.

### Changed

- Bundle the offline viewer at build time and fetch it only for HTML exports. Check its dependencies and verify that export styles work at both root and project URLs.
- Store ordinary example solves as consecutive time and timestamp delta pairs to reduce the initial download.

## [0.18.0] - 2026-12-27

### Added

- Export selected sessions as a single, read-only HTML report. Open it offline to explore charts, inspect solves and compare Recent ranges. Choose whether to include dates, comments and scrambles.
- Share the current Trends, Distribution or PB history chart as a PNG. Preview it at 16:9 (2560 × 1440) or 4:3 (2400 × 1800) and customize the theme, title, signature and visible details.
- Keep a warning beside the filename when a report cannot be saved and offer a shortcut to export it.
- Add a benchmark for large sessions and report estimated download sizes for both new and returning visitors.

### Changed

- Run analysis in a Web Worker so you can cancel during a large session and keep the previous report.
- Allow file imports while the example loads. Keep the example if the file picker is dismissed.
- Keep the add button visible while scrolling statistics on touchscreens and give the trend chart more room on small screens.
- Use Tab to inspect distribution percentiles. Move focus to the first comment after changing pages.
- Explain why Recent ranges above 50% always overlap and offer to edit the range. Single-range statistics still support up to 100%.
- Use the earliest and latest recorded solves for the session span and date picker. Show dates and counts when a comparison includes nonconsecutive solve numbers. Preserve export order for solve numbers and PBs.
- Support Rust’s `FromStr` for statistics, ranges and analysis options. Lock the development dependencies for formatting and browser tests.

### Fixed

- Window details and the nearest practice day could mark the solve following a DNF as another DNF. Show +2 penalties with the adjusted time.
- Conflicting session keys such as `session1` and `session01` could prevent an import. Prefer the canonical key with valid records, recover an alias when needed and identify skipped keys in diagnostics.

## [0.17.0] - 2026-12-24

### Added

- Edit a statistic or limit it to one session. Session-only statistics survive an import when both the displayed session number and name match.
- Plot rolling success rates and inspect the median time of successful solves in each window. Trends includes the last 12 attempts by default.
- Show the session mean or trimmed average in Trends. Mark the 25th, 50th and 75th percentiles in Distribution and show exact times on hover or tap.
- Compare each Recent range with the preceding range by count, percentage or calendar dates. Drag ranges or use the arrow keys to reorder them.
- Inspect the solves, trimmed times and scrambles behind an average PB and locate it in Trends.
- Find a session by its displayed number (e.g. `#01`) and select it with the arrow keys and Enter.
- Inspect missing averages, jump to the nearest practice day and open PB records from the chart.
- Pin chart points, jump to a solve by number and use Home and End to reach the first and last visible points.
- Enter exact slider values and undo the last removal in its original scope.
- Show progress for long analyses and allow cancellation between sessions.

### Changed

- Replace the Recent tags with a list. Add ranges at the top and edit or compare them in place.
- Keep the active tab visible on narrow screens and restore keyboard focus after editing statistics.
- Show solve windows, PB origins and distribution bin boundaries in chart tooltips.
- Compute only the requested statistic when the source, time zone and DNF setting match.
- Draw long trends by pixel column and PB charts directly from the records.
- Update the example, compress timestamps and load additional scrambles by session on demand. Run `just example` to regenerate the preview and scramble files.
- Ask before replacing a restored report when the file or example has changed. Keep the selected session when its rank changes.
- Show import diagnostics in the current language and identify skipped records by their position in the source session. Flag out-of-order timestamps without renumbering solves.
- Add `report_delta()`, `report_extra()` and `window_scrambles()` to the wasm API. Entries in `report_info().errors` after JSON parsing can now be objects as well as strings.
- Use fixed data for browser regression tests and check the public example separately.

### Fixed

- Missing or duplicate session ranks could displace valid ranks.
- Practice days and date ranges could still reflect the previous time zone after a reload.
- Very short, identical times could produce hundreds of axis labels.
- The Rust library omitted the leading zero in minutes for times such as `1:00:00.000`.
- Restoring reordered statistics could associate a label with the wrong data.
- Editing statistics in an older tab could overwrite a newer report saved in another tab.

## [0.16.0] - 2026-12-19

### Changed

- Add and remove statistics directly in Trends, Distribution and PB history. Choose a window size or bin width with a slider or a preset. Remove the text editor for analysis options.
- Show single solves, ao12 and ao100 in Trends by default. Use single solves and ao5 for PB history.
- Add and remove ranges in Recent by solve count, percentage (1–100%) or date. Choose “Latest” to include new solves on subsequent imports.
- Open the example on the first visit. Search for a session by name or number and switch between trends, distributions, PB history, recent solves and comments.
- Hover, tap or use the arrow keys to read values on a chart. Import the original file again to replace a saved report containing static images.
- Return chart data from Rust and draw the charts in the browser. Remove Plotters and its canvas backend.
- Update the wasm API. Call `init_analysis(options, data, locale)` without a canvas, read JSON with `report_info()` and `report_session(index)`, then call `clear_analysis()`. These replace `analysis_info()`, `analyze_nth_session()` and `get_timings()`.

## [0.15.0] - 2026-12-18

### Added

- Show the line number and reason for each invalid analysis option.
- Report errors in the data file and the number of records skipped. Keep valid solves even if the session name, rank or dates are missing.
- Add tests for the analyzer, the wasm package and the web app.

### Changed

- Speed up grouping and the calculation of means and averages. PB histories, grouping charts and trending charts now share the results for the same `stats`.
- Restore the last successful analysis on page reload. Reading the docs, switching languages or aborting an analysis no longer replaces the saved report.
- Render the navigator once per report and collapse it by default on smaller screens. Wide tables can be scrolled horizontally.
- Use `—` for unavailable results in the summary. Reject `ao2` since trimming both solves leaves none.
- Use `Option<Milliseconds>` for the time of a trending point in Rust. Add `clear_analysis()` to the wasm package.
- Update cargo deps, remove unused deps and check the code with Clippy and Biome.

### Fixed

- Incorrect means and averages due to rounding, overflow or the handling of DNFs.
- `recent(percentage%)` sometimes included an extra solve. Daylight saving time could also put a solve on the wrong date.
- An invalid `group` option or a session with no valid times could interrupt the analysis.
- Grouping charts could miss the slowest solve or cut off the last group. Trending charts could miss isolated points, constant times and solves of 0 ms.
- Session names, scrambles and comments containing Markdown or HTML could change the layout of the report.
- Starting another analysis before the previous one finished could mix up the reports.
- A failure to access browser storage could prevent analysis or clear the report.
- Some `.txt` files were rejected even though they were valid csTimer exports.
- Inconsistent languages on the first visit, changes to analysis options lost on reload and hidden navigator links still receiving clicks.

### Documentation

- Update both READMEs with examples of `recent`, notes on `dnfasok` and instructions for running the tests.

## [0.14.0] - 2026-03-29

### Added

- A new analysis option `dnfasok` to treat DNF records as OK (only for mean & average) (`#7`).

### Changed

- Update `.justfile`.
- Update cargo deps.

### Fixed

- Failed to analyze data files larger than 10MB (now the limit is 256MB).

### Documentation

- Update `example.txt`.

## [0.13.1] - 2025-11-30

### Added

- `.justfile`.

### Changed

- Update cargo deps.
- Accept code suggestions from Clippy.

## [0.13.0] - 2025-06-30

### Changed

- Grouping interval `0` is now treated as "auto", which means the analyzer will decide a proper interval based on session data.
  - It tries to make number of groups closest to a preset value.

### Fixed

- Option `group(stats, 0)` triggers a panic.

## [0.12.0] - 2025-06-16

### Changed

- A refactor of both frontend and backend.

### Documentation

- Fix todos in READMEs.
- Rejected `#3` and `#6`.

## [0.11.0] - 2025-05-12

### Added

- A locale button to switch between `English` and `简体中文`, this would affect the webpage and the analysis report.

## [0.10.2] - 2025-05-11

### Changed

- Uses a code block for a multiple-lines comment (a comment that contains '\n').

### Fixed

- The solve detail missing for a `Single` PB history containing 1 PB.

## [0.10.1] - 2025-05-01

### Fixed

- The promise that a session contains non-DNF records can be violated with sub-sessions derived from a session (with the `recent` option).
- Multi-line comments not rendered italic.
- 0 or 1 PB results in an empty PBs trending chart.

## [0.10.0] - 2025-04-25

### Added

- A new analysis option `recent` to stat (only `summary`) recent solves (`#1` `#2`), it takes the form of:
  - `recent(solves)` where `solves` is a number.
  - `recent(percentage%)` where `percentage` is in range [1, 99].
  - `recent(start-date)` stats the solves after the `start-date`.
  - `recent(start-date, end-date)` stats the solves in the range of dates.

## [0.9.1] - 2025-04-24

### Added

- A button to collapse or reset the navigator, this might improve UX on devices with smaller screens.

### Fixed

- The view does not scroll after any docs loaded.

## [0.9.0] - 2025-04-19

### Added

- Support for incremental rendering of the analysis report: the UI now updates after each session is analyzed, instead of waiting for the entire report to complete.

## [0.8.3] - 2025-04-18

### Added

- A floating navigator to jump between sessions (`#4`).

### Changed

- Combine the back-to-top button into the navigator.

### Documentation

- Fixed heading levels in `feedback.md`.

## [0.8.2] - 2025-04-18

### Added

- A back-to-top button (`#5`).

### Fixed

- Selecting the same data file does not trigger a rerun. This is helpful when you modify the options and try to re-analyze the same data file.

### Documentation

- `feedback.md` documenting user feedbacks.

## [0.8.1] - 2025-04-14

### Changed

- A total refactor of JS scripts by Claude (I hate frontend).

## [0.8.0] - 2025-04-13

### Added

- Leverage browser local storage and IndexedDB to keep user-modified contents, this includes:
  - analysis options.
  - selected file / docs name.
  - rendered analysis report / docs.
- A button resets analysis options to default.

### Fixed

- Grouping chart have a y-margin of 0 with too few records.

## [0.7.8] - 2025-04-12

### Changed

- Update cargo deps.
- Use a button element for GitHub link.
- The selected file/docs name now displays in the file selection box element.
- Optimize JS scripts.
- Optimize CSS styles.

### Removed

- Current version display at the page title.
- The `file-selected` element and related CSS styles.

### Fixed

- Session name displays as "\*\*\*\*" when the name is empty (now it falls back to `rank`).
- Undesired behaviors when an invalid file is selected.

### Documentation

- Fix "upload" "上传" in READMEs since the user data literally never uploads.
- Auto-format READMEs and `CHANGELOG.md`.

## [0.7.7] - 2025-04-11

### Added

- A version bar on the top of the page, showing version histories.
- A new feedback solution powered by Tally.
- A button for changelog display.

### Changed

- Default analysis options descriptions.
  - Add a line "# The options for analysis | 分析选项".
  - Rewrite "Grouping histograms" as "Grouping charts" in en-us.
- Display all 3 markdown contents (README, Changelog, analysis report) in the same container.
  - It is now impossible to display docs (README, Changelog) while keeping the analysis report contents.
- Rename "analyzer.js" to "analyze.js".

### Removed

- The SMTP feedback solution since it's too erroneous.
- The modal element for displaying READMEs.

## [0.7.6] - 2025-04-09

### Changed

- Margins for charts.
- Descriptive texts for charts.
- Default analysis options.

## [0.7.5] - 2025-04-08

### Fixed

- `PBs` chart can be misleading.

## [0.7.4] - 2025-04-08

### Added

- Chart for `PBs`.

### Changed

- Introduce constants in `stats.rs` to clarify chart generators.
- Rename wasm entrance function to `wasm_analyze`.
- Accept code suggestions from Clippy.

### Documentation

- Update cover images.
- Add missing documentation for functions and traits.

## [0.7.3] - 2025-04-05

### Changed

- Encapsulate some redundant code.
- Accept code suggestions from Clippy.

## [0.7.2] - 2025-04-04

### Added

- Display the oldest and newest (slowest and fastest) PBs in `PBs`.

### Changed

- Tip for the collapsible element is now "... more records" instead of "Expand".

### Fixed

- Paths to fonts in `style.css`.

### Documentation

- Update `example.txt`.

## [0.7.1] - 2025-04-04

### Added

- Display of days actually practiced in a session.
- Auto line-wrapping for `PBs` code block.
- Various textual and visual tweaks.

### Changed

- Rename and reorganize modules.
- Move CSS styles into `style.css`.

### Fixed

- Duplicate analysis options not properly removed.
- `Session::group` not respecting the specified `StatsType`.

### Documentation

- Docs coverage for fields and functions reach 100%.
- "Todo" section in READMEs.

## [0.7.0] - 2025-04-01

### Changed

- Rename (shortened) some analysis options.
  - `Overview` is now `Summary`.
  - `PbHistory` is now `PBs`.
  - `Grouping` is now `Group`.
  - `Trending` is now `Trend`.

### Fixed

- Erroneous behaviors when stats results are empty.

### Security

- Eliminate bare `unwrap()`s.
- Provide more info when something goes wrong.

## [0.6.0] - 2025-03-31

### Added

- Treat DNFs as empty points in trending chart.
- "Timings" chapter, containing info about timings.

### Changed

- Rename and optimize functions.
- Accept code suggestions from Clippy.

### Fixed

- Average stats differ from csTimer.

## [0.5.3] - 2025-03-30

### Fixed

- Remove "UTC" after every date-time display, since it now respects local timezone.

## [0.5.2] - 2025-03-30

### Added

- The local time offset from UTC to every date-time, they now respect the local timezone.

## [0.5.1] - 2025-03-30

### Changed

- Contents in the table cells are now center aligned.

### Fixed

- Tables rendered as plaintext after replacing `marked.js`.

### Documentation

- Change paths to cover images in READMEs, using `./assets` instead of GitHub raw contents.

## [0.5.0] - 2025-03-30

### Changed

- Replace `marked.js` with Rust crate `pulldown-cmark`, improving rendering performance.

## [0.4.4] - 2025-03-30

### Added

- Generation timing info for each paragraph, session and the whole analysis.

## [0.4.3] - 2025-03-30

### Changed

- Update `favicon.ico`.

### Fixed

- Asterisks in comments can lead to undesired parsing results.

### Documentation

- Add cover images for the repo.
- Rename "分析器" to "分析师" in `README-ZH.md`.

## [0.4.2] - 2025-03-29

### Added

- Description for grouping chart.

## [0.4.1] - 2025-03-29

### Changed

- Replace "upload" with "select" in `index.html` since the user data literally never uploads.
- Move JS scripts into JS files under `./js`.
- Optimize CSS styles.

### Fixed

- Comments not redered as `<strong>` when there are padding whitespaces.
- Links to docs and `example.txt`.
- Headers in analysis report have wrong colors.
- Undesired behaviors while analyzing.
  - Cursor turns into a pointer.
  - Web page is horizontally draggable.

### Documentation

- Fix links to GitHub Pages.
- Time interval descriptions for `Grouping`.
- Update `example.txt`, adding aliases for sessions.

## [0.4.0] - 2025-03-28

### Added

- Use JSON instead of Regex for parsing data in different formats (like that of a bluetooth cube).
- Collapsible elements folding `PBs(single)` and `Commented` record details (since they can be way too long).
- Useful links to csTimer, READMEs and source repo.
- A feedback submission element.
- An example input textfile `example.txt`.

### Changed

- Rename `file.rs` to `json.rs` to better represent its functionalities.
- Rework fields and functions for `Session`.
- Swap the CSS styles of scramble and comment, with scramble being italic and comment being strong.
- Rename some functions in `impl Session`.
- Move icon files into `./assets`.

### Fixed

- Parsing bluetooth cube data fails.
- Time less than 10s differs from that in csTimer.
- Erroneous charts when the minimum time in a session is less than 1s.
- Time less than 1s displayed with redundant zeroes.

## [0.3.3] - 2025-03-23

### Removed

- All functions and types that are useless in web.
- `ObsidianFlavor` option since it's useless in web.

### Fixed

- Parameters passed to image generating functions.
- Link to `favicon.ico` in `index.html`.

## [0.3.2] - 2025-03-22

### Added

- Icon file `favicon.ico`.

## [0.3.1] - 2025-03-22

### Fixed

- Default options differ from docs.

## [0.3.0] - 2025-03-22

### Added

- HTML canvas element and JS scripts to port image generation feature.

### Documentation

- Add READMEs.

## [0.2.1] - 2025-03-22

### Fixed

- Rename wasm packages to match the project name.

## [0.2.0] - 2025-03-22

### Added

- The Rust source code.

## [0.1.2] - 2025-03-22

### Changed

- Improve CSS styles.

## [0.1.1] - 2025-03-22

### Added

- Simple CSS styles.

## [0.1.0] - 2025-03-22

### Added

- This project as the web port of `csTimer-Analyzer`, hopefully serve as a secure, fast, configurable, and flexible tool for analyzing cubing practice data from csTimer.
- A simple webpage interface `index.html`.
- wasm packages.
