//! Structured data for interactive charts. All times are milliseconds except Unix timestamps.
use crate::analyze::for_each_section;
use crate::options::{AnalysisOption, StatsType, TargetRange};
use crate::record::Record;
use crate::session::Session;
use crate::time::Milliseconds;
use serde_json::{Map, Value, json};

fn summary(session: &Session, dnfasok: bool) -> Value {
    let (ok, plus, dnf) = session.solve_states();
    let (best, worst, mean, avg) = session.summary(dnfasok);
    json!({
        "count": session.record_count(), "ok": ok, "plus": plus, "dnf": dnf,
        "best": best, "worst": worst, "mean": mean, "avg": avg
    })
}

fn label(kind: &StatsType) -> String {
    match kind {
        StatsType::Single => "single".to_owned(),
        _ => kind.to_string(),
    }
}

fn row(number: usize, record: &Record, value: Option<Milliseconds>) -> Value {
    let mut fields = Map::new();
    fields.insert("i".to_owned(), number.into());
    fields.insert("t".to_owned(), record.time().into());
    fields.insert("state".to_owned(), record.solve_state().to_string().into());
    fields.insert("at".to_owned(), record.date_time().timestamp().into());
    fields.insert("scr".to_owned(), record.scramble().into());
    fields.insert("msg".to_owned(), record.comment().into());
    if let Some(pb) = value {
        fields.insert("value".to_owned(), pb.into());
    }
    Value::Object(fields)
}

// Empirical quartiles. Average the two adjacent scores at an exact rank boundary.
fn quartiles(trend: &[crate::stats::TrendPoint]) -> Option<[Milliseconds; 3]> {
    let mut times: Vec<_> = trend.iter().filter_map(|p| p.1).collect();
    times.sort_unstable();
    let at = |part: usize| {
        let rank = times.len().checked_mul(part)?;
        let a = *times.get(rank.checked_sub(1)? / 4)?;
        let b = *times.get(rank / 4)?;
        Some(b.saturating_sub(b.saturating_sub(a) / 2))
    };
    Some([at(1)?, at(2)?, at(3)?])
}

fn sections(session: &Session, options: &[AnalysisOption], dnfasok: bool) -> Vec<Value> {
    let mut sections = Vec::new();
    for_each_section(session, options, dnfasok, |option, trend| {
        let section = match option {
            AnalysisOption::Summary | AnalysisOption::DnfAsOk => return,
            AnalysisOption::Trend(kind) => {
                let values: Vec<_> = trend.iter().map(|point| point.1).collect();
                json!({"kind": "trend","uid":format!("trend:{}",label(kind)), "key": label(kind), "scale": kind.scale(), "values": values})
            }
            AnalysisOption::Pbs(kind) => {
                let rows: Vec<_> = session
                    .pbs_from_trend(trend)
                    .into_iter()
                    .map(|(i, value, record)| row(i.saturating_add(1), &record, Some(value)))
                    .collect();
                json!({"kind": "pb","uid":format!("pb:{}",label(kind)), "key": label(kind), "scale": kind.scale(), "rows": rows})
            }
            AnalysisOption::Group(kind, interval) => {
                let (step, bins) = Session::group_trend(*interval, trend);
                json!({"kind": "group","uid":format!("group:{},{interval}",label(kind)), "interval":interval, "key": label(kind), "scale": kind.scale(), "step": step, "bins": bins, "quartiles": quartiles(trend)})
            }
            AnalysisOption::Recent(range) => {
                let stats = session
                    .try_from_target_range(range)
                    .map(|sub| summary(&sub, dnfasok));
                let requested = match range {
                    TargetRange::DateRange(start, None) => start.to_string(),
                    TargetRange::DateRange(start, Some(end)) => format!("{start},{end}"),
                    _ => range.to_string(),
                };
                json!({"kind": "recent","uid": format!("recent:{requested}"), "key": range.to_string(), "summary": stats})
            }
            AnalysisOption::Commented => {
                let rows: Vec<_> = session
                    .commented_records()
                    .into_iter()
                    .map(|(i, r)| row(i, &r, None))
                    .collect();
                json!({"kind": "notes", "rows": rows})
            }
        };
        sections.push(section);
    });
    sections
}

pub fn session_delta(session: &Session, options: &[AnalysisOption], dnfasok: bool) -> String {
    json!({"id":session.id,"count":session.record_count(),"sections":sections(session,options,dnfasok)}).to_string()
}

pub fn session_report(session: &Session, options: &[AnalysisOption], dnfasok: bool) -> String {
    let (from, to) = session.date_time();
    let sections = sections(session, options, dnfasok);
    let mut result = Map::new();
    let dnfs = session
        .records()
        .iter()
        .enumerate()
        .filter(|(_, r)| r.solve_state().is_dnf())
        .map(|(i, _)| Value::from(i.saturating_add(1)))
        .collect();
    result.insert("dnfs".to_owned(), Value::Array(dnfs));
    let records = session.records();
    let failed = records
        .iter()
        .filter(|r| r.solve_state().is_dnf())
        .map(|r| Value::from(r.time()))
        .collect();
    let plus = records
        .iter()
        .enumerate()
        .filter(|(_, r)| r.solve_state().is_plus2())
        .map(|(i, _)| Value::from(i.saturating_add(1)))
        .collect();
    result.insert("failed".to_owned(), Value::Array(failed));
    result.insert("plus".to_owned(), Value::Array(plus));
    // A deleted display tab must not remove the common solve axis.
    if !options.contains(&AnalysisOption::Trend(StatsType::Single)) {
        let times = records
            .iter()
            .map(|r| Value::from((!r.solve_state().is_dnf()).then(|| r.time())))
            .collect();
        result.insert("singles".to_owned(), Value::Array(times));
    }
    result.insert("id".to_owned(), Value::from(session.id));
    result.insert("rank".to_owned(), Value::from(session.rank()));
    result.insert("name".to_owned(), Value::from(session.name()));
    result.insert("from".to_owned(), Value::from(from.timestamp()));
    result.insert("to".to_owned(), Value::from(to.timestamp()));
    result.insert("days".to_owned(), Value::from(session.days_with_record()));
    result.insert("summary".to_owned(), summary(session, dnfasok));
    result.insert("sections".to_owned(), Value::Array(sections));
    // Hover positions, PB changes and comments all refer to this same solve axis.
    let dates = session
        .records()
        .iter()
        .map(|r| Value::from(r.date_time().timestamp()))
        .collect();
    result.insert("dates".to_owned(), Value::Array(dates));
    Value::Object(result).to_string()
}
