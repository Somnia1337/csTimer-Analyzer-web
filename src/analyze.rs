use std::collections::HashMap;
use std::io::{self, Write};

use instant::{Duration, Instant};
use num_traits::ToPrimitive;
use web_sys::HtmlCanvasElement;

use crate::options::{AnalysisOption, StatsType};
use crate::record::{Record, markdown_text};
use crate::session::Session;
use crate::stats::TrendPoint;
use crate::time::{AsSeconds, HumanReadable};

/// Calculates a percentage.
fn percentage(count: usize, total: usize) -> f64 {
    if total > 0 {
        count.to_f64().unwrap_or_default() * 100.0 / total.to_f64().unwrap_or_default()
    } else {
        0.0
    }
}

/// Returns the letter 's' for a plural form
/// in en-us, or nothing for a single form.
fn plural_form(count: usize) -> String {
    if count <= 1 {
        String::new()
    } else {
        String::from("s")
    }
}

/// Writes a markdown heading with the specified level.
fn write_heading<W: Write>(writer: &mut W, level: usize, title: &str) -> io::Result<()> {
    writeln!(writer, "{} {}\n", "#".repeat(level), title)
}

/// Writes information about the dataset and parsed options.
pub fn write_analysis_info<W: Write>(
    writer: &mut W,
    sessions: &[Session],
    options: &[AnalysisOption],
) -> io::Result<bool> {
    write_heading(writer, 3, &t!("title.dataset"))?;

    if sessions.is_empty() {
        let info = t!("info.no-session-parsed");
        writeln!(writer, "{}\n", info)?;
        return Ok(true);
    }

    let session_count = sessions.len();
    let record_count = sessions
        .iter()
        .map(super::session::Session::record_count)
        .sum::<usize>();

    let session_info = t!(
        "session.info",
        session_count = session_count,
        session_count_plural = plural_form(session_count),
        record_count = record_count,
        record_plural = t!(
            "record.plural",
            record_count_plural = plural_form(record_count)
        ),
    );
    writeln!(writer, "{}\n", session_info)?;

    for session in sessions {
        writeln!(
            writer,
            "- [[#{}] **{}** (`{}` {})](#session{})",
            session.rank(),
            markdown_text(session.name()),
            session.record_count(),
            t!(
                "record.plural",
                record_count_plural = plural_form(session.record_count())
            ),
            session.rank(),
        )?;
    }
    writeln!(writer)?;

    write_heading(writer, 3, &t!("title.analysis-options"))?;

    if options
        .iter()
        .all(|op| matches!(op, AnalysisOption::DnfAsOk))
    {
        let info = t!("info.no-option-parsed");
        writeln!(writer, "{}\n", info)?;
        return Ok(true);
    }

    let option_count = options.len();
    let option_info = t!(
        "option.info",
        option_count = option_count,
        option_count_plural = plural_form(option_count)
    );
    writeln!(writer, "{}\n", option_info)?;

    for option in options {
        writeln!(writer, "- {}", option)?;
    }
    writeln!(writer)?;

    Ok(false)
}

/// Writes information about days practiced on a session.
fn write_session_date_time<W: Write>(writer: &mut W, session: &Session) -> io::Result<()> {
    let (start, end) = session.date_time();
    let (start, end) = (
        start.with_timezone(&chrono::Local).date_naive(),
        end.with_timezone(&chrono::Local).date_naive(),
    );
    let days = session.days_with_record();
    let total_days = usize::try_from(end.signed_duration_since(start).num_days())
        .map_or(days, |span| span.saturating_add(1));

    let t_days_total = t!(
        "session.days-total",
        start = start,
        end = end,
        total_days = total_days,
        total_days_plural = plural_form(total_days),
    );
    let t_days_practiced = t!(
        "session.days-practiced",
        days = days,
        days_plural = plural_form(days),
        percentage = format!("{:.1}%", percentage(days, total_days)),
        total_days = total_days
    );

    writeln!(writer, "- {}\n- {}\n", t_days_total, t_days_practiced)
}

/// Writes the details of some `Record`s, a HTML collapsible
/// element will be added when there are more than one `Record`.
fn write_records_detail<'a, W: Write>(
    writer: &mut W,
    mut records: impl ExactSizeIterator<Item = (usize, &'a Record)>,
) -> io::Result<()> {
    let Some((number, first)) = records.next() else {
        return Ok(());
    };
    writeln!(writer, "[#{}] {}", number, first)?;

    if records.len() > 0 {
        writeln!(
            writer,
            "<details>\n<summary>... {}</summary>\n",
            t!("session.more-records")
        )?;
        for pair in records {
            writeln!(writer, "[#{}] {}", pair.0, pair.1)?;
        }
        writeln!(writer, "</details>\n")?;
    }

    Ok(())
}

/// Writes two tables in the summary section.
fn write_summary_table<W: Write>(
    writer: &mut W,
    session: &Session,
    dnfasok: bool,
) -> io::Result<()> {
    let (best, worst, mean, average) = session.summary(dnfasok);
    let display =
        |value: Option<u32>| value.map_or_else(|| "—".to_owned(), |time| time.to_readable_string());
    let summary = format!(
        r"| {} | {} | {} | {} |
| :-: | :-: | :-: | :-: |
| `{}` | `{}` | `{}` | `{}` |",
        t!("stats.best"),
        t!("stats.worst"),
        t!("stats.mean"),
        t!("stats.average"),
        display(best),
        display(worst),
        display(mean),
        if session.record_count() < 3 {
            "—".to_owned()
        } else {
            average.map_or_else(|| String::from("DNF"), |avg| avg.to_readable_string())
        }
    );

    let (ok, plus2, dnf) = session.solve_states();
    let record_count = session.record_count();
    let solve_states = format!(
        r"| OK | +2 | DNF |
| :-: | :-: | :-: |
| `{}` | `{}` `({:.2}%)` | `{}` `({:.2}%)` |",
        ok,
        plus2,
        percentage(plus2, record_count),
        dnf,
        percentage(dnf, record_count),
    );

    writeln!(writer, "{}\n\n{}\n", summary, solve_states)
}

/// Writes a quote with a label and a message.
fn write_message<W: Write>(writer: &mut W, label: &str, content: &str) -> io::Result<()> {
    let cs = t!("colon-space");
    writeln!(writer, "> **{}**{cs}{}\n", label, content)
}

/// Report drawing and PNG export errors in the same section.
fn write_chart<W: Write>(
    writer: &mut W,
    canvas: &HtmlCanvasElement,
    desc: &str,
    drawing: Result<(), Box<dyn std::error::Error>>,
    error_key: &str,
) -> io::Result<()> {
    let image = drawing.and_then(|()| {
        let url = canvas.to_data_url().map_err(|_| "Canvas export failed")?;
        if !url.starts_with("data:image/png;base64,") {
            return Err("Missing PNG data".into());
        }
        Ok(url)
    });
    match image {
        Ok(url) => writeln!(writer, "![{}]({})\n", markdown_text(desc), url),
        Err(e) => write_message(writer, &t!("label.error"), &t!(error_key, error_info = e)),
    }
}

/// Writes debug information about analysis timings.
pub fn write_timings<W: Write>(
    writer: &mut W,
    parsing_time: Duration,
    timings: &[(usize, Duration)],
    overall_time: Duration,
) -> io::Result<()> {
    let cs = t!("colon-space");

    write_heading(writer, 3, &t!("title.timings"))?;

    writeln!(
        writer,
        "- {}{cs}{:.1?}",
        t!("timings.data-parsing"),
        parsing_time
    )?;
    writeln!(
        writer,
        "- {}{cs}{:.1?}",
        t!("timings.analyzing"),
        overall_time
    )?;
    for (rank, timing) in timings {
        writeln!(
            writer,
            "\t- {} [#{}]{cs}{:.1?}",
            t!("timings.session"),
            rank,
            timing
        )?;
    }

    Ok(())
}

fn write_pbs<W: Write>(
    writer: &mut W,
    session: &Session,
    s_type: &StatsType,
    trend: &[TrendPoint],
    canvas: &HtmlCanvasElement,
) -> io::Result<()> {
    let pbs = session.pbs_from_trend(trend);

    let (Some(first), Some(last)) = (pbs.first(), pbs.last()) else {
        return write_message(
            writer,
            &t!("label.info"),
            &t!("info.no-pb-history", s_type = s_type),
        );
    };
    let (first_pb, last_pb) = (first.1, last.1);
    let pb_count = pbs.len();
    let pbs_desc = pbs
        .iter()
        .map(|pair| pair.1.to_readable_string())
        .collect::<Vec<_>>()
        .join(" -> ");

    writeln!(
        writer,
        r"<details>
<summary><code>{} -> {}</code> {}</summary>

```
{}
```

</details>
",
        first_pb.to_readable_string(),
        last_pb.to_readable_string(),
        t!(
            "stats.pbs",
            pb_count = pb_count,
            pb_count_plural = plural_form(pb_count),
        ),
        pbs_desc,
    )?;

    if pb_count > 1 {
        let cs = t!("colon-space");
        let trends = session.pbs_trends(&pbs);
        let desc = format!("{}{cs}{} {}", session, s_type, t!("stats.pbs-desc"));
        write_chart(
            writer,
            canvas,
            &desc,
            session.draw_trending(canvas, &trends, &desc),
            "error.trending-chart-fail",
        )?;
    }
    if matches!(s_type, StatsType::Single) {
        write_records_detail(
            writer,
            pbs.iter()
                .map(|(i, _, record)| (i.saturating_add(1), record.as_ref())),
        )?;
    }
    Ok(())
}

/// Writes an analysis section.
fn write_section<W: Write>(
    writer: &mut W,
    session: &Session,
    op: &AnalysisOption,
    trend: &[TrendPoint],
    dnfasok: bool,
    canvas: &HtmlCanvasElement,
) -> io::Result<()> {
    if let Some(s_type) = op.stats_type() {
        let s_scale = s_type.scale();
        if session.record_count() < s_scale {
            return write_message(
                writer,
                &t!("label.info"),
                &t!("info.records-not-enough", s_type = s_type),
            );
        }
    }

    match op {
        AnalysisOption::Summary => write_summary_table(writer, session, dnfasok),

        AnalysisOption::DnfAsOk => Ok(()),
        AnalysisOption::Pbs(s_type) => write_pbs(writer, session, s_type, trend, canvas),

        AnalysisOption::Group(s_type, interval) => {
            let (interval, groups) = Session::group_trend(*interval, trend);
            if groups.is_empty() {
                return write_message(writer, &t!("label.info"), &t!("info.no-valid-score"));
            }

            let cs = t!("colon-space");
            let desc = format!(
                "{}{cs}{} {} {}",
                session,
                s_type,
                t!("stats.groups"),
                t!("stats.groups-interval", interval = interval.as_seconds()),
            );

            write_chart(
                writer,
                canvas,
                &desc,
                session.draw_grouping(canvas, &groups, interval, &desc),
                "error.grouping-chart-fail",
            )
        }

        AnalysisOption::Trend(s_type) => {
            if trend.iter().all(|p| p.1.is_none()) {
                let message = if matches!(s_type, StatsType::Single) {
                    t!("info.all-dnf")
                } else {
                    t!("info.no-valid-score")
                };
                return write_message(writer, &t!("label.info"), &message);
            }

            let cs = t!("colon-space");
            let desc = format!("{}{cs}{} {}", session, s_type, t!("stats.trends"));

            let drawing = session.draw_trending(canvas, trend, &desc);
            let drawn = drawing.is_ok();
            write_chart(writer, canvas, &desc, drawing, "error.trending-chart-fail")?;
            if drawn {
                write_message(writer, &t!("label.tips"), &t!("info.empty-points"))?;
            }
            Ok(())
        }

        AnalysisOption::Recent(target) => match session.try_from_target_range(target) {
            Some(sub_session) => {
                let record_count = sub_session.record_count();
                let t_recent_record_count = t!(
                    "stats.recent-record-count",
                    record_count = record_count,
                    record_count_plural = plural_form(record_count)
                );
                writeln!(writer, "{}\n", t_recent_record_count)?;
                write_summary_table(writer, &sub_session, dnfasok)
            }
            None => write_message(writer, &t!("label.info"), &t!("info.no-recent-record")),
        },

        AnalysisOption::Commented => {
            let commented = session.commented_records();

            if commented.is_empty() {
                write_message(writer, &t!("label.info"), &t!("info.no-commented-record"))
            } else {
                write_records_detail(
                    writer,
                    commented.iter().map(|(i, record)| (*i, record.as_ref())),
                )
            }
        }
    }
}

/// Analyzes a single session with parsed options.
pub fn analyze_session<W: Write>(
    session: &Session,
    options: &[AnalysisOption],
    dnfasok: bool,
    writer: &mut W,
    canvas: &HtmlCanvasElement,
) -> io::Result<Duration> {
    let session_timer = Instant::now();

    let record_count = session.record_count();
    let session_heading = format!(
        "<a id=\"session{}\">[#{}] **{}** (`{}` {})</a>",
        session.rank(),
        session.rank(),
        markdown_text(session.name()),
        record_count,
        t!(
            "record.plural",
            record_count_plural = plural_form(record_count)
        ),
    );
    write_heading(writer, 3, &session_heading)?;
    write_session_date_time(writer, session)?;

    // Share each series across PBs, groups and charts, then drop it at its last use.
    let last_use: HashMap<_, _> = options
        .iter()
        .enumerate()
        .filter_map(|(i, op)| op.stats_type().map(|kind| (*kind, i)))
        .collect();
    let mut series = HashMap::new();
    for (index, op) in options.iter().enumerate() {
        if matches!(op, AnalysisOption::DnfAsOk) {
            continue;
        }
        write_heading(writer, 4, &op.to_string())?;
        let kind = op.stats_type().filter(|k| k.scale() <= record_count);
        let trend = kind.map_or(&[][..], |k| {
            series
                .entry(*k)
                .or_insert_with(|| session.trend(k, dnfasok))
                .as_slice()
        });
        write_section(writer, session, op, trend, dnfasok, canvas)?;
        if let Some(k) = kind
            && last_use.get(k) == Some(&index)
        {
            series.remove(k);
        }
    }

    Ok(session_timer.elapsed())
}
