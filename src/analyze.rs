use std::collections::HashMap;
use std::io::{self, Write};

use crate::options::AnalysisOption;
use crate::record::markdown_text;
use crate::session::Session;
use crate::stats::TrendPoint;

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

pub(crate) fn for_each_section(
    session: &Session,
    options: &[AnalysisOption],
    dnfasok: bool,
    mut visit: impl FnMut(&AnalysisOption, &[TrendPoint]),
) {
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
        let kind = op.stats_type();
        let trend = kind.map_or(&[][..], |k| {
            series
                .entry(*k)
                .or_insert_with(|| session.trend(k, dnfasok))
                .as_slice()
        });
        visit(op, trend);
        if let Some(k) = kind
            && last_use.get(k) == Some(&index)
        {
            series.remove(k);
        }
    }
}
