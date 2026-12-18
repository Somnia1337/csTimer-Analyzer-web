use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::rc::Rc;

use chrono::NaiveDate;
use plotters::prelude::*;
use plotters_canvas::CanvasBackend;
use wasm_bindgen::JsCast;
use web_sys::{CanvasRenderingContext2d, HtmlCanvasElement};

use crate::options::StatsType;
use crate::record::{Record, SolveState};
use crate::session::{GroupTime, Session};
use crate::time::{AsSeconds, HumanReadable, Milliseconds, Seconds};

/// The one-based solve number and its result. A zero time is still a result.
pub type TrendPoint = (usize, Option<Milliseconds>);

const TRIM_DIVISOR: usize = 20; // Trim 5% from each end.

const MARGIN: i32 = 20;
const SPACING_RATE: f32 = 0.05;
const STROKE_WIDTH: u32 = 4;

const AXIS_DESC_FONT_SIZE: i32 = 40;
const CAPTION_FONT_SIZE: i32 = 48;
const LABEL_AREA_SIZE: i32 = 160;
const RIGHT_TICK_SPACE: i32 = 100;
const LABEL_FONT_SIZE: i32 = 32;

const MONOSPACE: &str = "JetBrains Mono, Consolas, Courier New, monospace";
const PLOT_COLOR: RGBColor = RGBColor(91, 169, 253);

// Measure on the canvas because DOM text can wrap at the viewport width.
fn caption_font(text: &str, canvas: &HtmlCanvasElement) -> FontDesc<'static> {
    let font = (MONOSPACE, CAPTION_FONT_SIZE).into_font();
    let available = f64::from(canvas.width()) - f64::from(2 * MARGIN + RIGHT_TICK_SPACE);
    if let Ok(Some(context)) = canvas.get_context("2d")
        && let Ok(ctx) = context.dyn_into::<CanvasRenderingContext2d>()
    {
        ctx.set_font(&format!("{}px {}", CAPTION_FONT_SIZE, MONOSPACE));
        if let Ok(metrics) = ctx.measure_text(text)
            && metrics.width() > available
            && available > 0.0
        {
            return font.resize(f64::from(CAPTION_FONT_SIZE) * available / metrics.width());
        }
    }
    font
}

/// Round to the nearest millisecond, with half milliseconds rounded up.
fn round_mean(times: impl ExactSizeIterator<Item = Milliseconds>) -> Option<Milliseconds> {
    let count = times.len();
    let sum = times.map(u64::from).try_fold(0_u64, u64::checked_add)?;
    rounded(sum, count)
}

fn rounded(sum: u64, count: usize) -> Option<Milliseconds> {
    let count = u64::try_from(count).ok()?;
    let quotient = sum.checked_div(count)?;
    let round_up = sum.checked_rem(count)? >= count.div_ceil(2);
    Milliseconds::try_from(quotient.checked_add(u64::from(round_up))?).ok()
}

fn bounds(mut times: impl Iterator<Item = Milliseconds>) -> Option<(Milliseconds, Milliseconds)> {
    let first = times.next()?;
    Some(times.fold((first, first), |(min, max), time| {
        (min.min(time), max.max(time))
    }))
}

fn auto_interval(range: Option<(Milliseconds, Milliseconds)>) -> Milliseconds {
    const GRAIN: u32 = 100;
    const TARGET_GROUPS: u32 = 24;
    let span = range.map_or(0, |(min, max)| max.abs_diff(min));
    let lower = (span / TARGET_GROUPS / GRAIN).max(1).saturating_mul(GRAIN);
    let upper = lower.saturating_add(GRAIN);
    let distance = |step| {
        span.checked_div(step)
            .unwrap_or_default()
            .abs_diff(TARGET_GROUPS)
    };
    if distance(upper) < distance(lower) {
        upper
    } else {
        lower
    }
}

fn group_times(data: impl IntoIterator<Item = Milliseconds>, step: Milliseconds) -> Vec<GroupTime> {
    // Sparse bins keep memory proportional to the number of solves even for a 1 ms step.
    let mut bins = BTreeMap::new();
    for time in data {
        let start = time.saturating_sub(time.checked_rem(step).unwrap_or_default());
        let count = bins.entry(start).or_insert(0_usize);
        *count = count.saturating_add(1);
    }
    bins.into_iter().collect()
}

// Sort DNFs last and use the record index to distinguish ties.
type Entry = (bool, Milliseconds, usize);

#[derive(Default)]
struct Window {
    low: BTreeSet<Entry>,
    middle: BTreeSet<Entry>,
    high: BTreeSet<Entry>,
    sum: u64,
    dnfs: usize,
}

impl Window {
    // The two tails each hold at most cut elements. Only the middle contributes.
    fn insert(&mut self, mut entry: Entry, cut: usize) {
        if cut != 0 {
            self.low.insert(entry);
            if self.low.len() <= cut {
                return;
            }
            let Some(next) = self.low.pop_last() else {
                return;
            };
            self.high.insert(next);
            if self.high.len() <= cut {
                return;
            }
            let Some(next) = self.high.pop_first() else {
                return;
            };
            entry = next;
            self.middle.insert(entry);
        }
        self.sum = self.sum.saturating_add(u64::from(entry.1));
        self.dnfs = self.dnfs.saturating_add(usize::from(entry.0));
    }

    fn remove(&mut self, old: Entry, cut: usize) {
        let leaving = if cut == 0 || self.middle.remove(&old) {
            old
        } else if self.low.remove(&old) {
            let Some(next) = self.middle.pop_first() else {
                return;
            };
            self.low.insert(next);
            next
        } else {
            self.high.remove(&old);
            let Some(next) = self.middle.pop_last() else {
                return;
            };
            self.high.insert(next);
            next
        };
        self.sum = self.sum.saturating_sub(u64::from(leaving.1));
        self.dnfs = self.dnfs.saturating_sub(usize::from(leaving.0));
    }
}

impl Session {
    /// Count of days that has at least a `Record` in the `Session`.
    pub fn days_with_record(&self) -> usize {
        self.records()
            .iter()
            .map(|r| r.date_time().with_timezone(&chrono::Local).date_naive())
            .collect::<HashSet<NaiveDate>>()
            .len()
    }

    /// Missing single results and empty means have no numeric value.
    pub fn summary(
        &self,
        dnfasok: bool,
    ) -> (
        Option<Milliseconds>,
        Option<Milliseconds>,
        Option<Milliseconds>,
        Option<Milliseconds>,
    ) {
        let range = bounds(self.records_not_dnf().iter().map(|r| r.time()));
        let records = if dnfasok {
            self.records()
        } else {
            self.records_not_dnf()
        };
        let mean = round_mean(records.iter().map(|r| r.time()));
        let count = self.record_count();
        // A one-off summary only needs one sort, not a rolling window.
        let cut = count.div_ceil(TRIM_DIVISOR);
        let take = count.saturating_sub(cut.saturating_mul(2));
        let average = if take == 0 || count.saturating_sub(records.len()) > cut {
            None
        } else {
            let mut times: Vec<_> = records.iter().map(|r| r.time()).collect();
            times.sort_unstable();
            round_mean(times.into_iter().skip(cut).take(take))
        };
        (range.map(|r| r.0), range.map(|r| r.1), mean, average)
    }

    /// Count penalties among valid singles. The remaining records are DNFs.
    pub fn solve_states(&self) -> (usize, usize, usize) {
        let valid = self.record_not_dnf_count();
        let plus2 = self
            .records_not_dnf()
            .iter()
            .filter(|r| r.solve_state() == SolveState::Plus2)
            .count();
        (
            valid.saturating_sub(plus2),
            plus2,
            self.record_count().saturating_sub(valid),
        )
    }

    /// `Record`s that broke the personal best of the
    /// specified `StatsType`, with its index and the new PB.
    pub fn pbs(&self, s_type: &StatsType, dnfasok: bool) -> Vec<(usize, Milliseconds, Rc<Record>)> {
        self.pbs_from_trend(&self.trend(s_type, dnfasok))
    }

    pub(crate) fn pbs_from_trend(
        &self,
        trend: &[TrendPoint],
    ) -> Vec<(usize, Milliseconds, Rc<Record>)> {
        let mut pb = None;
        let mut pbs = Vec::new();
        for (i, (record, &(_, value))) in self.records().iter().zip(trend).enumerate() {
            if let Some(stats) = value
                && pb.is_none_or(|previous| stats < previous)
            {
                pb = Some(stats);
                pbs.push((i, stats, Rc::clone(record)));
            }
        }

        pbs
    }

    /// A trend of time of pbs over solves.
    pub fn pbs_trends(&self, pbs: &[(usize, Milliseconds, Rc<Record>)]) -> Vec<TrendPoint> {
        let mut changes = pbs.iter().peekable();
        let mut current = None;
        (1..=self.record_count())
            .enumerate()
            .map(|(i, solve)| {
                if let Some((_, pb, _)) = changes.next_if(|entry| entry.0 == i) {
                    current = Some(*pb);
                }
                (solve, current)
            })
            .collect()
    }

    /// Auto interval for single solves.
    pub fn decide_interval(&self) -> Milliseconds {
        auto_interval(bounds(self.records_not_dnf().iter().map(|r| r.time())))
    }

    /// Non-empty bins sorted by their inclusive lower bound.
    pub fn group(
        &self,
        interval: Milliseconds,
        s_type: &StatsType,
        dnfasok: bool,
    ) -> Vec<GroupTime> {
        Self::group_trend(interval, &self.trend(s_type, dnfasok)).1
    }

    pub(crate) fn group_trend(
        interval: Milliseconds,
        trend: &[TrendPoint],
    ) -> (Milliseconds, Vec<GroupTime>) {
        let scores = trend.iter().filter_map(|p| p.1);
        let step = if interval == 0 {
            auto_interval(bounds(scores.clone()))
        } else {
            interval
        };
        (step, group_times(scores, step))
    }

    /// A moving mean needs only a running sum. A trimmed average also maintains
    /// ordered tails, so sliding a window never requires sorting it again.
    pub fn trend(&self, s_type: &StatsType, dnfasok: bool) -> Vec<TrendPoint> {
        let scale = s_type.scale();
        let cut = if matches!(s_type, StatsType::Average(_)) {
            scale.div_ceil(TRIM_DIVISOR)
        } else {
            0
        };
        let take = scale.saturating_sub(cut.saturating_mul(2));
        let count_dnf = !dnfasok || matches!(s_type, StatsType::Single);
        let entry = |i, r: &Record| (count_dnf && r.solve_state().is_dnf(), r.time(), i);
        let mut window = Window::default();
        (1..)
            .zip(self.records())
            .enumerate()
            .map(|(i, (number, record))| {
                window.insert(entry(i, record), cut);
                if let Some(old) = i.checked_sub(scale)
                    && let Some(r) = self.records().get(old)
                {
                    window.remove(entry(old, r), cut);
                }
                let result = if number >= scale && window.dnfs == 0 {
                    rounded(window.sum, take)
                } else {
                    None
                };
                (number, result)
            })
            .collect()
    }

    /// Draws an image on canvas, visualizes grouping results.
    pub fn draw_grouping(
        &self,
        canvas: &HtmlCanvasElement,
        groups: &[GroupTime],
        interval: Milliseconds,
        desc: &str,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let count_max = groups.iter().map(|g| g.1).max().unwrap_or_default();

        let t_min = groups.first().ok_or("No groups to draw")?.0;
        let t_max = groups.last().ok_or("No groups to draw")?.0;
        let plot_width = canvas
            .width()
            .saturating_sub((LABEL_AREA_SIZE + RIGHT_TICK_SPACE + 2 * MARGIN).unsigned_abs());
        let span = t_max
            .abs_diff(t_min)
            .checked_div(interval)
            .ok_or("Invalid interval")?;
        if span >= plot_width {
            return Err(t!("error.dense").into_owned().into());
        }

        let root = CanvasBackend::with_canvas_object(canvas.clone())
            .ok_or("Failed to acquire canvas backend")?
            .into_drawing_area();
        root.fill(&WHITE)?;

        let x_margin = (interval.as_seconds() * SPACING_RATE * 100.0).min(2.0);
        let y_margin = (count_max / 20).max(1);
        let x_spec = (t_min.as_seconds().max(x_margin) - x_margin)
            ..(t_max.as_seconds() + interval.as_seconds() + x_margin);
        let y_spec = 0..count_max.saturating_add(y_margin);
        let mut chart = ChartBuilder::on(&root)
            .caption(desc, caption_font(desc, canvas))
            .margin(MARGIN)
            .x_label_area_size(LABEL_AREA_SIZE)
            .y_label_area_size(LABEL_AREA_SIZE)
            .margin_right(MARGIN + RIGHT_TICK_SPACE)
            .build_cartesian_2d(x_spec, y_spec)?;

        chart
            .configure_mesh()
            .label_style((MONOSPACE, LABEL_FONT_SIZE).into_font())
            .axis_desc_style((MONOSPACE, AXIS_DESC_FONT_SIZE).into_font())
            .x_desc(t!("chart.group-x-desc"))
            .y_desc(t!("chart.group-y-desc"))
            .x_label_formatter(&Seconds::to_readable_string)
            .draw()?;

        chart.draw_series(groups.iter().map(|&(start, count)| {
            let x = start.as_seconds();
            Rectangle::new(
                [(x, 0), (x + interval.as_seconds(), count)],
                PLOT_COLOR.filled(),
            )
        }))?;

        root.present()?;

        Ok(())
    }

    /// Draws an image on canvas, visualizes trending results.
    pub fn draw_trending(
        &self,
        canvas: &HtmlCanvasElement,
        trends: &[TrendPoint],
        desc: &str,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let n = self.record_count();
        let (min, max) = bounds(trends.iter().filter_map(|p| p.1)).ok_or("No trend data")?;
        let (t_min, t_max) = (min.as_seconds(), max.as_seconds());

        let root = CanvasBackend::with_canvas_object(canvas.clone())
            .ok_or("Failed to acquire canvas backend")?
            .into_drawing_area();
        root.fill(&WHITE)?;

        let margin = ((t_max - t_min) * SPACING_RATE).max(0.5);
        let x_spec = 0..n.saturating_add(1);
        let y_spec = (t_min - margin).max(0.0)..t_max + margin;
        let mut chart = ChartBuilder::on(&root)
            .caption(desc, caption_font(desc, canvas))
            .margin(MARGIN)
            .x_label_area_size(LABEL_AREA_SIZE)
            .y_label_area_size(LABEL_AREA_SIZE)
            .margin_right(MARGIN + RIGHT_TICK_SPACE)
            .build_cartesian_2d(x_spec, y_spec)?;

        chart
            .configure_mesh()
            .label_style((MONOSPACE, LABEL_FONT_SIZE).into_font())
            .axis_desc_style((MONOSPACE, AXIS_DESC_FONT_SIZE).into_font())
            .x_desc(t!("chart.trend-x-desc"))
            .y_label_formatter(&Seconds::to_readable_string)
            .draw()?;

        for segment in trends
            .split(|point| point.1.is_none())
            .filter(|segment| !segment.is_empty())
        {
            if let [(i, Some(time))] = segment {
                chart.draw_series(std::iter::once(Circle::new(
                    (*i, time.as_seconds()),
                    7,
                    PLOT_COLOR.filled(),
                )))?;
            } else {
                chart.draw_series(LineSeries::new(
                    segment
                        .iter()
                        .filter_map(|&(i, value)| value.map(|t| (i, t.as_seconds()))),
                    PLOT_COLOR.stroke_width(STROKE_WIDTH),
                ))?;
            }
        }

        root.present()?;

        Ok(())
    }

    /// `Record`s with a comment.
    pub fn commented_records(&self) -> Vec<(usize, Rc<Record>)> {
        (1..)
            .zip(self.records())
            .filter(|(_, record)| !record.comment().is_empty())
            .map(|(i, record)| (i, Rc::clone(record)))
            .collect()
    }
}
