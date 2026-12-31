use std::fmt;

use chrono::DateTime;

use crate::time::{HumanReadable, Milliseconds};

/// Valid states of a solve, same as the "state" in csTimer.
#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub enum SolveState {
    /// No penalty.
    Ok,

    /// Plus 2 seconds.
    Plus2,

    /// Did not finish.
    Dnf,
}

impl fmt::Display for SolveState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let literal = match self {
            Self::Ok => "Ok",
            Self::Plus2 => "+2",
            Self::Dnf => "DNF",
        };

        write!(f, "{}", literal)
    }
}

impl SolveState {
    /// Returns true if state is Ok.
    pub const fn is_ok(self) -> bool {
        matches!(self, Self::Ok)
    }

    /// Returns true if state is Plus2.
    pub const fn is_plus2(self) -> bool {
        matches!(self, Self::Plus2)
    }

    /// Returns true if state is Dnf.
    pub const fn is_dnf(self) -> bool {
        matches!(self, Self::Dnf)
    }
}

/// A cubing record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Record {
    solve_state: SolveState,
    time: Milliseconds,
    scramble: String,
    comment: String,
    date_time: Option<i64>,
}

impl Record {
    /// Creates a new `Record` from its fields.
    pub const fn from(
        solve_state: SolveState,
        time: Milliseconds,
        scramble: String,
        comment: String,
        date_time: i64,
    ) -> Self {
        Self::with_timestamp(solve_state, time, scramble, comment, Some(date_time))
    }

    pub(crate) const fn with_timestamp(
        solve_state: SolveState,
        time: Milliseconds,
        scramble: String,
        comment: String,
        date_time: Option<i64>,
    ) -> Self {
        Self {
            solve_state,
            time,
            scramble,
            comment,
            date_time,
        }
    }

    /// The solve state of a `Record`.
    pub const fn solve_state(&self) -> SolveState {
        self.solve_state
    }

    /// The time of a `Record`.
    pub const fn time(&self) -> Milliseconds {
        self.time
    }

    /// The scramble of a `Record`.
    pub fn scramble(&self) -> &str {
        &self.scramble
    }

    /// The comment of a `Record`.
    pub fn comment(&self) -> &str {
        &self.comment
    }

    /// Unix seconds when supplied by the export. Zero is a valid timestamp.
    pub const fn timestamp(&self) -> Option<i64> {
        self.date_time
    }

    pub(crate) fn local_date_time(&self) -> Option<DateTime<chrono::Local>> {
        DateTime::from_timestamp(self.date_time?, 0).map(|date| date.with_timezone(&chrono::Local))
    }

    /// The date-time of a `Record`, in `chrono::DateTime`.
    /// This legacy accessor defaults to the Unix epoch. Use `timestamp` to detect missing dates.
    pub fn date_time(&self) -> DateTime<chrono::Utc> {
        self.date_time
            .and_then(|s| DateTime::from_timestamp(s, 0))
            .unwrap_or_default()
    }
}

/// Keep imported text literal inside Markdown, including links and inline HTML.
pub(crate) fn markdown_text(text: &str) -> String {
    use std::fmt::Write;
    let mut output = String::with_capacity(text.len());
    for ch in text.chars() {
        if ch.is_ascii_punctuation() || ch.is_ascii_control() {
            let _ = write!(output, "&#{};", u32::from(ch));
        } else {
            output.push(ch);
        }
    }
    output
}

impl fmt::Display for Record {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let cs = t!("colon-space");
        let solve_state = if self.solve_state.is_ok() {
            String::new()
        } else {
            format!("- {}{cs}**{}**\n", t!("record.state"), self.solve_state)
        };

        let text = markdown_text(self.scramble());
        let scramble = if self.scramble().contains('\n') {
            format!("<pre><code>{}</code></pre>", text)
        } else {
            format!("<i>{}</i>", text)
        };

        let comment = if self.comment.is_empty() {
            String::new()
        } else {
            format!(
                "- {}{cs}<strong>{}</strong>\n",
                t!("record.comment"),
                markdown_text(self.comment()).replace("&#10;", "<br>")
            )
        };

        write!(
            f,
            "@{}\n\n{}- {}{cs}`{}`\n- {}{cs}{}\n{}",
            self.local_date_time().map_or_else(
                || "—".to_owned(),
                |date| date.format("%Y-%m-%d %H:%M:%S").to_string()
            ),
            solve_state,
            t!("record.time"),
            self.time.to_readable_string(),
            t!("record.scramble"),
            scramble,
            comment
        )
    }
}
