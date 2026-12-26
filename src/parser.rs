use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Local, Offset};
use serde_json::{Value, json};

use crate::options::AnalysisOption;
use crate::record::{Record, SolveState};
use crate::session::Session;
use crate::time::Milliseconds;

/// Parse all recoverable sessions, ignoring diagnostics.
pub fn parse_sessions(input: &str) -> Vec<Session> {
    parse_export(input).0
}

/// Preserve usable records even when their metadata is missing.
pub fn parse_sessions_with_errors(input: &str) -> (Vec<Session>, Vec<String>) {
    let (sessions, diagnostics) = parse_export(input);
    (
        sessions,
        diagnostics.into_iter().map(Diagnostic::message).collect(),
    )
}

pub(crate) enum Diagnostic {
    Text(String),
    BadSession(usize),
    Alias {
        key: String,
        kept: String,
        count: usize,
    },
    Rank(usize, usize),
    Date(usize),
    Skipped {
        id: usize,
        first: usize,
        count: usize,
        reason: &'static str,
    },
}

impl Diagnostic {
    fn message(self) -> String {
        match self {
            Self::Text(text) => text,
            Self::Alias { key, kept, count } => {
                t!("error.alias", key = key, kept = kept, count = count).into_owned()
            }
            Self::BadSession(id) => t!("error.bad-session", id = id).into_owned(),
            Self::Rank(id, rank) => t!("error.bad-rank", id = id, rank = rank).into_owned(),
            Self::Date(id) => t!("error.bad-date", id = id).into_owned(),
            Self::Skipped {
                id,
                first,
                count,
                reason,
            } => t!(
                "error.skipped",
                id = id,
                first = first,
                count = count,
                reason = t!(reason)
            )
            .into_owned(),
        }
    }

    pub(crate) fn value(self) -> Value {
        match self {
            Self::Text(text) => Value::String(text),
            Self::Alias { key, kept, count } => {
                json!({"code":"alias","key":key,"kept":kept,"count":count})
            }
            Self::BadSession(id) => json!({"code":"session","id":id}),
            Self::Rank(id, rank) => json!({"code":"rank","id":id,"rank":rank}),
            Self::Date(id) => json!({"code":"date","id":id}),
            Self::Skipped {
                id,
                first,
                count,
                reason,
            } => json!({"code":reason,"id":id,"first":first,"count":count}),
        }
    }
}

pub(crate) fn parse_export(input: &str) -> (Vec<Session>, Vec<Diagnostic>) {
    let data: Value = match serde_json::from_str(input) {
        Ok(data) => data,
        Err(e) => {
            return (
                Vec::new(),
                vec![Diagnostic::Text(
                    t!("error.bad-json", line = e.line(), column = e.column()).into_owned(),
                )],
            );
        }
    };
    let Some(root) = data.as_object() else {
        return (
            Vec::new(),
            vec![Diagnostic::Text(t!("error.bad-root").into_owned())],
        );
    };
    let metadata = data
        .pointer("/properties/sessionData")
        .and_then(Value::as_str)
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .unwrap_or_default();
    let mut errors = Vec::new();
    let mut ranks = HashSet::new();
    let mut pending: Vec<_> = unique_sessions(root, &mut errors)
        .into_iter()
        .map(|(id, records)| {
            let meta = metadata.get(id.to_string()).unwrap_or(&Value::Null);
            (id, meta, records, None)
        })
        .collect();
    // Reserve explicit ranks before assigning any fallback. Lowest numeric ID wins ties.
    for (_, meta, _, reserved) in &mut pending {
        *reserved = meta
            .get("rank")
            .and_then(Value::as_u64)
            .and_then(|n| usize::try_from(n).ok())
            .filter(|&n| n > 0 && ranks.insert(n));
    }
    let mut sessions = Vec::with_capacity(pending.len());
    let mut next = 1_usize;
    for (id, meta, records, reserved) in pending {
        let Some(first) = records.first() else {
            continue;
        };
        let rank = reserved.unwrap_or_else(|| {
            while !ranks.insert(next) {
                next = next.saturating_add(1);
            }
            errors.push(Diagnostic::Rank(id, next));
            next
        });
        let name = meta
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map_or_else(|| rank.to_string(), str::to_owned);

        let first_time = first.date_time().timestamp();
        let actual = records
            .iter()
            .fold((first_time, first_time), |(min, max), r| {
                let epoch = r.date_time().timestamp();
                (min.min(epoch), max.max(epoch))
            });
        if meta
            .get("date")
            .and_then(|dates| Some((timestamp(dates.get(0)?)?, timestamp(dates.get(1)?)?)))
            .is_none_or(|(start, end)| start > actual.0 || end < actual.1)
        {
            errors.push(Diagnostic::Date(id));
        }
        let mut session = Session::from(rank, name, actual, records);
        session.id = id;
        sessions.push(session);
    }

    sessions.sort_unstable_by_key(Session::rank);
    (sessions, errors)
}

// The canonical decimal spelling is shortest. Break alias ties lexically,
// and reserve an ID only after finding at least one recoverable record.
fn unique_sessions(
    root: &serde_json::Map<String, Value>,
    errors: &mut Vec<Diagnostic>,
) -> Vec<(usize, Vec<Record>)> {
    let mut candidates: Vec<_> = root
        .iter()
        .filter_map(|(key, value)| {
            let id = key.strip_prefix("session")?.parse::<usize>().ok()?;
            Some((id, key, value))
        })
        .collect();
    candidates.sort_unstable_by_key(|&(id, key, _)| (id, key.len(), key));
    if candidates.is_empty() {
        errors.push(Diagnostic::Text(t!("error.bad-root").into_owned()));
    }
    let mut sessions = Vec::new();
    let mut chosen = None;
    for (id, key, value) in candidates {
        if let Some((_, kept)) = chosen.filter(|(previous, _)| *previous == id) {
            errors.push(Diagnostic::Alias {
                key: key.clone(),
                kept: String::from(kept),
                count: value.as_array().map_or(0, Vec::len),
            });
            continue;
        }
        let Some(rows) = value.as_array() else {
            errors.push(Diagnostic::BadSession(id));
            continue;
        };
        let records = parse_records(rows, id, errors);
        if !records.is_empty() {
            chosen = Some((id, key.as_str()));
            sessions.push((id, records));
        }
    }
    sessions
}

// Store UTC seconds and apply the offset for each instant only when needed.
fn timestamp(value: &Value) -> Option<i64> {
    let seconds = value.as_i64()?;
    let utc = DateTime::from_timestamp(seconds, 0)?;
    utc.naive_utc()
        .checked_add_offset(utc.with_timezone(&Local).offset().fix())?;
    Some(seconds)
}

fn parse_records(rows: &[Value], id: usize, errors: &mut Vec<Diagnostic>) -> Vec<Record> {
    // Keep diagnostics bounded even when an entire session is malformed.
    let mut skipped = BTreeMap::new();
    let mut records = Vec::new();
    for (position, row) in (1_usize..).zip(rows) {
        match parse_record(row) {
            Ok(record) => records.push(record),
            Err(reason) => {
                let entry = skipped.entry(reason).or_insert((position, 0_usize));
                entry.1 = entry.1.saturating_add(1);
            }
        }
    }
    for (key, (first, count)) in skipped {
        errors.push(Diagnostic::Skipped {
            id,
            first,
            count,
            reason: key,
        });
    }
    records
}

fn parse_record(row: &Value) -> Result<Record, &'static str> {
    let timing = row.get(0).ok_or("error.shape")?;
    let mut state = match timing.get(0).and_then(Value::as_i64) {
        Some(0) => SolveState::Ok,
        Some(2000) => SolveState::Plus2,
        Some(-1) => SolveState::Dnf,
        _ => return Err("error.shape"),
    };
    let raw = timing.get(1).and_then(Value::as_i64).ok_or("error.time")?;
    let mut millis = Milliseconds::try_from(raw.unsigned_abs()).map_err(|_| "error.time")?;
    if raw < 0 {
        state = SolveState::Dnf;
    } else if state.is_plus2() {
        millis = millis.checked_add(2000).ok_or("error.time")?;
    }
    let scramble = row.get(1).and_then(Value::as_str).ok_or("error.shape")?;
    let comment = row.get(2).and_then(Value::as_str).ok_or("error.shape")?;
    let epoch = row.get(3).and_then(timestamp).ok_or("error.epoch")?;
    Ok(Record::from(
        state,
        millis,
        scramble.to_owned(),
        comment.trim().to_owned(),
        epoch,
    ))
}

/// Parses options and removes duplicates.
pub fn parse_options(options: &str) -> Vec<AnalysisOption> {
    parse_options_with_errors(options).0
}

pub(crate) fn parse_options_with_errors(options: &str) -> (Vec<AnalysisOption>, Vec<String>) {
    let mut seen = HashSet::new();
    let mut parsed = Vec::new();
    let mut errors = Vec::new();
    for (line, text) in (1_usize..).zip(options.lines()) {
        let text = text.split_once('#').map_or(text, |(op, _)| op).trim();
        if text.is_empty() {
            continue;
        }
        match AnalysisOption::try_from(text.to_ascii_lowercase().as_str()) {
            Ok(op) if seen.insert(op.clone()) => parsed.push(op),
            Ok(_) => {}
            Err(reason) => {
                errors.push(t!("error.option-line", line = line, reason = reason).into_owned());
            }
        }
    }
    (parsed, errors)
}
