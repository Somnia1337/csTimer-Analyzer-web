//! Structured data for interactive charts. All times are milliseconds except Unix timestamps.
use crate::analyze::for_each_section;
use crate::options::{AnalysisOption, StatsType};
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

pub fn session_report(session: &Session, options: &[AnalysisOption], dnfasok: bool) -> String {
    let (from, to) = session.date_time();
    let mut sections = Vec::new();
    for_each_section(session, options, dnfasok, |option, trend| {
        let section = match option {
            AnalysisOption::Summary | AnalysisOption::DnfAsOk => return,
            AnalysisOption::Trend(kind) => {
                let values: Vec<_> = trend.iter().map(|point| point.1).collect();
                json!({"kind": "trend", "key": label(kind), "scale": kind.scale(), "values": values})
            }
            AnalysisOption::Pbs(kind) => {
                let rows: Vec<_> = session
                    .pbs_from_trend(trend)
                    .into_iter()
                    .map(|(i, value, record)| row(i.saturating_add(1), &record, Some(value)))
                    .collect();
                json!({"kind": "pb", "key": label(kind), "scale": kind.scale(), "rows": rows})
            }
            AnalysisOption::Group(kind, interval) => {
                let (step, bins) = Session::group_trend(*interval, trend);
                json!({"kind": "group", "key": label(kind), "scale": kind.scale(), "step": step, "bins": bins})
            }
            AnalysisOption::Recent(range) => {
                let stats = session
                    .try_from_target_range(range)
                    .map(|sub| summary(&sub, dnfasok));
                json!({"kind": "recent", "key": range.to_string(), "summary": stats})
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
    let mut result = Map::new();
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
