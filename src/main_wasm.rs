use std::cell::RefCell;
use std::fmt::Write;

use instant::{Duration, Instant};
use pulldown_cmark::{Options, Parser, html};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

use crate::analyze::{analyze_session, write_analysis_info, write_timings};
use crate::options::AnalysisOption;
use crate::parser::{parse_options_with_errors, parse_sessions_with_errors};
use crate::session::Session;

thread_local! {
    static STATE: RefCell<Option<GlobalAnalysisState>> = const { RefCell::new(None) };
}

/// Keeps the state of an analysis between
/// every JS call to wasm functions.
struct GlobalAnalysisState {
    options: Vec<AnalysisOption>,
    info: String,
    dnfasok: bool,
    sessions: Vec<Session>,
    canvas: HtmlCanvasElement,
    parsing_time: Duration,
    analysis_timer: Instant,
    session_times: Vec<(usize, Duration)>,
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
pub fn init_analysis(
    options_txt: &[u8],
    data_txt: &[u8],
    canvas: HtmlCanvasElement,
    locale: &str,
) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();

    if STATE.with(|cell| cell.borrow().is_some()) {
        return Err(JsValue::from_str("An analysis is already running"));
    }
    rust_i18n::set_locale(locale);

    let options_str = std::str::from_utf8(options_txt)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse options: {}", e)))?;
    let data_str = std::str::from_utf8(data_txt)
        .map_err(|e| JsValue::from_str(&format!("Failed to parse data: {}", e)))?;

    let parsing_timer = Instant::now();

    let (mut options, option_errors) = parse_options_with_errors(options_str);
    let (mut sessions, data_errors) = parse_sessions_with_errors(data_str);
    let parsing_time = parsing_timer.elapsed();
    let analysis_timer = Instant::now();

    // Build the header once, before separating flags from executable sections.
    let mut header = Vec::new();
    let empty = write_analysis_info(&mut header, &sessions, &options)
        .map_err(|e| JsValue::from_str(&format!("Failed to write analysis info: {}", e)))?;
    let mut info =
        String::from_utf8(header).map_err(|e| JsValue::from_str(&format!("UTF-8 error: {}", e)))?;
    for message in data_errors.into_iter().chain(option_errors) {
        info.push_str("> ");
        info.push_str(&message);
        info.push_str("\n\n");
    }
    if empty {
        let _ = write!(info, "\n**{}**", t!("error.aborted"));
        sessions.clear();
    }
    let dnfasok = options.contains(&AnalysisOption::DnfAsOk);
    options.retain(|op| !matches!(op, AnalysisOption::DnfAsOk));
    let state = GlobalAnalysisState {
        options,
        info,
        dnfasok,
        sessions,
        canvas,
        parsing_time,
        analysis_timer,
        session_times: Vec::new(),
    };

    STATE.with(|cell| {
        *cell.borrow_mut() = Some(state);
    });

    Ok(())
}

/// Provides information about the dataset and parsed options.
#[wasm_bindgen]
pub fn analysis_info() -> Result<JsValue, JsValue> {
    STATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|s| JsValue::from_str(&s.info))
            .ok_or_else(|| JsValue::from_str("State not found"))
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

/// Provides the analysis for the session specified by JS.
#[wasm_bindgen]
pub fn analyze_nth_session(n: usize) -> Result<JsValue, JsValue> {
    let mut result = Err(JsValue::from_str("State not found"));

    STATE.with(|cell| {
        let mut borrow = cell.borrow_mut();
        if let Some(ref mut state) = *borrow {
            let Some(session) = state.sessions.get(n) else {
                result = Err(JsValue::from_str("Invalid session index"));
                return;
            };
            let mut chunk = Vec::new();

            match analyze_session(
                session,
                &state.options,
                state.dnfasok,
                &mut chunk,
                &state.canvas,
            ) {
                Ok(duration) => {
                    state.session_times.push((session.rank(), duration));
                    let markdown = String::from_utf8(chunk)
                        .map_err(|e| JsValue::from_str(&format!("UTF-8 error: {}", e)));
                    result = markdown.map(JsValue::from);
                }
                Err(e) => {
                    result = Err(JsValue::from_str(&format!(
                        "Failed to analyze session: {}",
                        e
                    )));
                }
            }
        }
    });

    result
}

/// Provides debug information about analysis timings.
#[wasm_bindgen]
pub fn get_timings() -> Result<JsValue, JsValue> {
    let mut result = Err(JsValue::from_str("Analysis state not initialized"));

    STATE.with(|cell| {
        let mut maybe_state = cell.borrow_mut();

        if let Some(state) = maybe_state.take() {
            let mut chunk = Vec::new();

            if let Err(e) = write_timings(
                &mut chunk,
                state.parsing_time,
                &state.session_times,
                state.analysis_timer.elapsed(),
            ) {
                result = Err(JsValue::from_str(&format!(
                    "Failed to append timings: {}",
                    e
                )));
                return;
            }

            match String::from_utf8(chunk) {
                Ok(markdown) => result = Ok(JsValue::from_str(&markdown)),
                Err(e) => result = Err(JsValue::from_str(&format!("UTF-8 error: {}", e))),
            }
        }
    });

    result
}
