#![allow(clippy::missing_errors_doc)]
#![allow(clippy::must_use_candidate)]
#![allow(clippy::uninlined_format_args)]

#[macro_use]
extern crate rust_i18n;

i18n!("locales", fallback = "en");

pub mod analyze;

pub mod main_wasm;

pub mod options;

pub mod parser;

pub mod record;

mod report;

pub mod session;

pub mod stats;

pub mod time;
