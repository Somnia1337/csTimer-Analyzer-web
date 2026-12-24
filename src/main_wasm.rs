use std::cell::RefCell;

use pulldown_cmark::{Options, Parser, html};
use wasm_bindgen::prelude::*;

use crate::options::AnalysisOption;
use crate::parser::{parse_export, parse_options_with_errors};
use crate::session::Session;

thread_local! {
    static STATE: RefCell<Option<GlobalAnalysisState>> = const { RefCell::new(None) };
}

/// Parsed input held while the browser consumes one interactive session at a time.
struct GlobalAnalysisState {
    options: Vec<AnalysisOption>,
    report_info: String,
    dnfasok: bool,
    sessions: Vec<Session>,
}

/// Converts the markdown content to HTML, a
/// more time-efficient equivalent to marked.js.
#[wasm_bindgen]
pub fn render_markdown(input: &str) -> JsValue {
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);

    let parser = Parser::new_ext(input, options);
    let mut html_output = String::new();
    html::push_html(&mut html_output, parser);

    JsValue::from_str(&html_output)
}

/// Initializes the analysis, parses options and sessions.
#[wasm_bindgen]
pub fn init_analysis(options_txt: &str, data_txt: &[u8], locale: &str) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();

    if STATE.with(|cell| cell.borrow().is_some()) {
        return Err(JsValue::from_str("An analysis is already running"));
    }
    rust_i18n::set_locale(locale);

    let (options, errors) = parse_options_with_errors(options_txt);
    let mut errors: Vec<_> = errors.into_iter().map(serde_json::Value::String).collect();
    let dnfasok = options.contains(&AnalysisOption::DnfAsOk);
    let valid = options
        .iter()
        .any(|op| !matches!(op, AnalysisOption::DnfAsOk));
    let data = std::str::from_utf8(data_txt)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse data: {}", e)))?;
    let sessions = if valid {
        let (sessions, diagnostics) = parse_export(data);
        errors.extend(
            diagnostics
                .into_iter()
                .map(crate::parser::Diagnostic::value),
        );
        sessions
    } else {
        Vec::new()
    };
    let applied: Vec<_> = options.iter().map(ToString::to_string).collect();
    let report_info = serde_json::json!({
        "errors": errors, "applied": applied, "count": options.len(),
        "dnf": dnfasok, "show": options.contains(&AnalysisOption::Summary), "valid": valid,
    })
    .to_string();
    STATE.with(|cell| {
        *cell.borrow_mut() = Some(GlobalAnalysisState {
            options,
            report_info,
            dnfasok,
            sessions,
        });
    });
    Ok(())
}

/// Structured metadata for the interactive report, including parser diagnostics.
#[wasm_bindgen]
pub fn report_info() -> Result<String, JsValue> {
    STATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|s| s.report_info.clone())
            .ok_or_else(|| JsValue::from_str("State not found"))
    })
}

/// Serialize one session at a time so the browser can yield between sessions.
#[wasm_bindgen]
pub fn report_session(n: usize) -> Result<String, JsValue> {
    render_session(n, crate::report::session_report)
}

/// Return only requested sections when extending an existing report.
#[wasm_bindgen]
pub fn report_delta(n: usize) -> Result<String, JsValue> {
    render_session(n, crate::report::session_delta)
}

/// Compute extra statistics only for the matching session on a full import.
#[wasm_bindgen]
pub fn report_extra(n: usize, options: &str) -> Result<String, JsValue> {
    let extra = crate::parser::parse_options(options);
    render_session(n, |session, _, dnf| {
        crate::report::session_delta(session, &extra, dnf)
    })
}

fn render_session(
    n: usize,
    render: impl FnOnce(&Session, &[AnalysisOption], bool) -> String,
) -> Result<String, JsValue> {
    STATE.with(|cell| {
        let borrow = cell.borrow();
        let state = borrow
            .as_ref()
            .ok_or_else(|| JsValue::from_str("State not found"))?;
        let session = state
            .sessions
            .get(n)
            .ok_or_else(|| JsValue::from_str("Invalid session index"))?;
        Ok(render(session, &state.options, state.dnfasok))
    })
}

/// Release a cancelled or failed analysis. Safe after successful completion too.
#[wasm_bindgen]
pub fn clear_analysis() {
    STATE.with(|cell| {
        cell.borrow_mut().take();
    });
}

/// Provides number of sessions to be analyzed.
#[wasm_bindgen]
pub fn get_session_count() -> usize {
    STATE.with(|cell| cell.borrow().as_ref().map_or(0, |s| s.sessions.len()))
}

/// Resolve a one-based PB window using exactly the same skipped rows as the report.
#[wasm_bindgen]
pub fn window_scrambles(
    data: &[u8],
    id: usize,
    end: usize,
    size: usize,
) -> Result<String, JsValue> {
    let input = std::str::from_utf8(data).map_err(|_| JsValue::from_str("Invalid UTF-8"))?;
    let sessions = crate::parser::parse_sessions(input);
    let rows = sessions
        .iter()
        .find(|s| s.id == id)
        .and_then(|s| s.records().get(end.checked_sub(size)?..end))
        .ok_or_else(|| JsValue::from_str("Invalid window"))?;
    Ok(serde_json::Value::Array(rows.iter().map(|r| r.scramble().into()).collect()).to_string())
}
