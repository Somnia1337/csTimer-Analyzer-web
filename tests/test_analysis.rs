use cstimer_analyzer_web::{
    analyze::write_analysis_info,
    options::{AnalysisOption, StatsType, TargetRange},
    parser::{parse_options, parse_sessions},
    record::{Record, SolveState},
    session::Session,
};
use pulldown_cmark::{Parser, html};
use serde_json::json;

fn solve(state: SolveState, time: u32) -> Record {
    Record::from(state, time, String::new(), String::new(), 0)
}

fn session(records: Vec<Record>) -> Session {
    Session::from(1, "Test".to_owned(), (0, 0), records)
}

fn singles(times: &[u32]) -> Session {
    session(times.iter().map(|&ms| solve(SolveState::Ok, ms)).collect())
}

#[test]
fn grouping_includes_the_final_boundary() {
    let data = singles(&[10_000, 10_499, 10_500]);
    assert_eq!(
        data.group(500, &StatsType::Single, false),
        [(10_000, 2), (10_500, 1)]
    );
    assert_eq!(
        singles(&[10_000]).group(500, &StatsType::Single, false),
        [(10_000, 1)]
    );
    assert_eq!(
        singles(&[0, u32::MAX]).group(1, &StatsType::Single, false),
        [(0, 1), (u32::MAX, 1)]
    );
}

#[test]
fn group_needs_valid_windows_and_uses_their_range() {
    let data = session(vec![
        solve(SolveState::Dnf, 10_000),
        solve(SolveState::Ok, 11_000),
        solve(SolveState::Ok, 12_000),
    ]);
    assert_eq!(data.group(500, &StatsType::Mean(3), false), []);
    assert_eq!(data.group(0, &StatsType::Mean(3), true), [(11_000, 1)]);
    let mixed = singles(&[1_000, 999_000, 1_000, 999_000]);
    assert_eq!(mixed.group(0, &StatsType::Mean(2), false), [(500_000, 3)]);
}

#[test]
fn invalid_group_arguments_do_not_discard_other_options() {
    let input = "# ignored\ngroup(single)\nsummary\ngroup(mo3,1,2)\ngroup(ao5, -1)\nGROUP(single, 0) # auto\nsummary";
    assert_eq!(
        parse_options(input),
        [
            AnalysisOption::Summary,
            AnalysisOption::Group(StatsType::Single, 0),
        ]
    );
    assert!(AnalysisOption::try_from("recent()").is_err());
}

#[test]
fn means_use_wide_sums_and_round_once() {
    let data = session(vec![solve(SolveState::Ok, 60_000); 80_000]);
    assert_eq!(
        data.summary(false),
        (Some(60_000), Some(60_000), Some(60_000), Some(60_000))
    );
    for kind in [StatsType::Mean(80_000), StatsType::Average(80_000)] {
        assert_eq!(
            data.pbs(&kind, false).first().map(|entry| entry.1),
            Some(60_000)
        );
    }
    let mut times = vec![20_000; 999];
    times.push(20_499);
    assert_eq!(singles(&times).summary(false).2, Some(20_000));
    assert_eq!(singles(&[10_000, 10_001]).summary(false).2, Some(10_001));
    assert_eq!(singles(&[]).summary(false), (None, None, None, None));
}

#[test]
fn dnf_flag_only_changes_mean_and_average() {
    let dnfs: Vec<_> = [10_000, 12_000, 14_000]
        .map(|t| solve(SolveState::Dnf, t))
        .into();
    let mut records = vec![solve(SolveState::Plus2, 13_000)];
    records.extend(dnfs);
    let data = session(records);
    assert_eq!(data.solve_states(), (0, 1, 3));
    let recent = data
        .try_from_target_range(&TargetRange::SolvesCount(3))
        .unwrap_or_else(|| singles(&[]));
    assert_eq!(recent.summary(false), (None, None, None, None));
    assert_eq!(
        recent.summary(true),
        (None, None, Some(12_000), Some(12_000))
    );
    assert_eq!(recent.group(0, &StatsType::Single, true), []);
    assert_eq!(recent.group(0, &StatsType::Average(3), true), [(12_000, 1)]);
    assert_eq!(recent.pbs(&StatsType::Single, true), []);
}

#[test]
fn average_trims_dnfs_before_the_slowest_valid_solve() {
    let mut records = vec![solve(SolveState::Dnf, 1_000)];
    records.extend([2_000, 3_000, 4_000, 6_000].map(|t| solve(SolveState::Ok, t)));
    let data = session(records);
    assert_eq!(data.summary(false).3, Some(4_333));
    assert_eq!(data.summary(true).3, Some(3_000));
    assert_eq!(
        data.trend(&StatsType::Mean(3), false),
        [
            (1, None),
            (2, None),
            (3, None),
            (4, Some(3_000)),
            (5, Some(4_333))
        ]
    );
    let pb = data.pbs(&StatsType::Single, false);
    assert_eq!(
        data.pbs_trends(&pb),
        [
            (1, None),
            (2, Some(2_000)),
            (3, Some(2_000)),
            (4, Some(2_000)),
            (5, Some(2_000))
        ]
    );
}

#[test]
fn recent_percentage_includes_all_solves_at_one_hundred() {
    assert_eq!(
        TargetRange::try_from("100%").ok(),
        Some(TargetRange::Percentage(100))
    );
    for invalid in ["0%", "101%", "0.5%"] {
        assert!(TargetRange::try_from(invalid).is_err());
    }
}

#[test]
fn recent_percentage_rounds_up_partial_solves() {
    for (n, expected) in [(50, 15), (51, 16)] {
        let data = session(vec![solve(SolveState::Ok, 1_004); n]);
        let recent = data.try_from_target_range(&TargetRange::Percentage(30));
        assert_eq!(recent.as_ref().map(Session::record_count), Some(expected));
    }
}

#[test]
fn imported_text_stays_literal_in_markdown() {
    let comment = r#"*note* <b>raw</b> \\ \""#;
    let scramble = "U\n```\n<em>text</em>";
    let metadata = json!({"1":{"name":"*abc* [name] <i>text</i>", "rank":1}});
    let file = json!({
        "properties":{"sessionData":metadata.to_string()},
        "session1":[
            [[-1, 12_000], scramble, comment, 0],
            [[0, 4_294_967_297_u64], "", "", 0],
            [[2000, u32::MAX], "", "", 0],
            [[0, i64::MIN], "", "", 0]
        ]
    });
    let mut sessions = parse_sessions(&file.to_string());
    let first = sessions.first();
    assert_eq!(first.map(Session::record_count), Some(1));
    let entry = first.and_then(|s| s.records().first());
    assert_eq!(entry.map(|r| r.comment()), Some(comment));
    assert_eq!(entry.map(|r| r.scramble()), Some(scramble));
    assert_eq!(first.map(|s| s.commented_records().len()), Some(1));
    let record = entry.map_or_else(String::new, ToString::to_string);
    sessions.push(singles(&[1_000, 2_000]));
    let mut info = Vec::new();
    assert!(matches!(
        write_analysis_info(&mut info, &sessions, &[AnalysisOption::Commented]),
        Ok(false)
    ));
    let markdown = String::from_utf8_lossy(&info);
    assert!(markdown.contains("(`1` record)"));
    let mut rendered = String::new();
    html::push_html(&mut rendered, Parser::new(&markdown));
    html::push_html(&mut rendered, Parser::new(&record));
    assert!(rendered.contains("*abc* [name] &lt;i&gt;text&lt;/i&gt;"));
    assert!(rendered.contains("*note* &lt;b&gt;raw&lt;/b&gt;"));
    assert!(!rendered.contains("<em>"));
    assert!(rendered.contains("```"));
}

#[test]
fn rolling_windows_match_independently_sorted_summaries() {
    let records: Vec<_> = (0_u32..150)
        .map(|i| match i % 17 {
            0 => solve(SolveState::Dnf, 13_000),
            1 => solve(SolveState::Ok, 0),
            2 => solve(SolveState::Ok, u32::MAX),
            3 => solve(SolveState::Plus2, 2_500),
            _ => solve(SolveState::Ok, i.pow(3) % 13),
        })
        .collect();
    let data = session(records.clone());
    for scale in [3, 5, 12, 20, 21, 39, 40, 41, 100, 150] {
        for dnfasok in [false, true] {
            let ao = data.trend(&StatsType::Average(scale), dnfasok);
            let mo = data.trend(&StatsType::Mean(scale), dnfasok);
            let results = ao.iter().zip(&mo).skip(scale.saturating_sub(1));
            for (window, (avg, mean)) in records.windows(scale).zip(results) {
                let reference = session(window.to_vec());
                let (_, _, expected_mean, expected_avg) = reference.summary(dnfasok);
                assert_eq!(avg.1, expected_avg, "ao{scale} at {}", avg.0);
                let valid = dnfasok || reference.record_not_dnf_count() == scale;
                assert_eq!(mean.1, if valid { expected_mean } else { None });
            }
        }
    }
}

#[test]
fn zero_is_a_score_and_missing_is_a_gap() {
    let data = session(vec![solve(SolveState::Dnf, 50), solve(SolveState::Ok, 0)]);
    let expected = [(1, None), (2, Some(0))];
    assert_eq!(data.trend(&StatsType::Single, true), expected);
    assert_eq!(
        data.pbs_trends(&data.pbs(&StatsType::Single, false)),
        expected
    );
    assert_eq!(
        parse_options("trend(ao1)\ntrend(ao2)\ntrend(ao3)"),
        [
            AnalysisOption::Trend(StatsType::Single),
            AnalysisOption::Trend(StatsType::Average(3))
        ]
    );
}

#[test]
fn valid_data_survives_missing_metadata_and_invalid_records() {
    let data = json!({
        "session1": [
            [[0, -1200], "", "", 123],
            [[2000, 3000], "", "", 45],
            [[0, u32::MAX], "", "", 222],
            [[2000, u32::MAX], "", "", 1],
            [[0, 1], "", "", i64::MAX],
            null
        ],
        "session2": [[[0, 1000], "", "", 321]],
        "properties": {"sessionData": json!({"2":{"rank":2,"name":"  ","date":[400,399]}}).to_string()}
    });
    let (sessions, errors) =
        cstimer_analyzer_web::parser::parse_sessions_with_errors(&data.to_string());
    assert_eq!(sessions.len(), 2);
    assert_eq!(sessions.first().map(Session::solve_states), Some((1, 1, 1)));
    let results: Vec<_> = sessions
        .iter()
        .map(|s| {
            let (a, b) = s.date_time();
            (s.name(), a.timestamp(), b.timestamp())
        })
        .collect();
    assert_eq!(results, [("1", 45, 222), ("2", 321, 321)]);
    let times: Vec<_> = sessions
        .iter()
        .flat_map(Session::records)
        .map(|r| r.time())
        .collect();
    assert_eq!(times, [1200, 5000, u32::MAX, 1000]);
    assert_eq!(errors.len(), 6);
}

#[test]
fn string_parsers_match_the_legacy_entry_points() {
    macro_rules! compare {
        ($kind:ty, $($text:expr),+) => {
            $(assert_eq!(
                $text.parse::<$kind>().map_err(|err| err.to_string()),
                <$kind>::try_from($text).map_err(|err| err.to_string())
            );)+
        };
    }
    compare!(StatsType, "", "ao2", "ao5", "mo12", "single");
    compare!(TargetRange, "", "2026-02-29", "2024-02-29", "50%", "12");
    compare!(
        AnalysisOption,
        "",
        "trend(ao2)",
        "recent(2026-02-29)",
        "group(single,500)",
        "trend(ao12)"
    );
}

#[test]
fn undated_records_keep_their_scores_without_a_calendar_day() {
    let input = json!({
        "session1": [[[0, 8_000.999_999_999_999], null, "note", null], [[2000, 6000]]],
        "properties": {"sessionData": json!({"1": {"name": 7, "rank": 2}}).to_string()}
    });
    let (sessions, diagnostics) =
        cstimer_analyzer_web::parser::parse_sessions_with_errors(&input.to_string());
    assert_eq!(diagnostics.len(), 1);
    assert_eq!(sessions.len(), 1);
    for group in sessions {
        assert_eq!(group.name(), "7");
        assert_eq!(group.timestamps(), None);
        assert_eq!(group.days_with_record(), 0);
        assert_eq!(group.summary(false).2, Some(8001));
        for record in group.records() {
            assert_eq!(record.timestamp(), None);
            assert!(!record.to_string().contains("1970"));
        }
    }
}
