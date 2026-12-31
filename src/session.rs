use std::fmt;
use std::rc::Rc;

use chrono::DateTime;

use crate::options::TargetRange;
use crate::record::Record;
use crate::time::Milliseconds;

/// A training session, same as the "session" in csTimer.
#[derive(Debug, Clone)]
pub struct Session {
    /// Original csTimer session key, independent of display order.
    pub(crate) id: usize,
    rank: usize,
    name: String,
    date_time: Option<(i64, i64)>,
    records: Vec<Rc<Record>>,
    records_not_dnf: Vec<Rc<Record>>,
}

impl Session {
    /// Creates a new `Session` from its fields.
    pub fn from(
        rank: usize,
        name: String,
        date_time: impl Into<Option<(i64, i64)>>,
        records: Vec<Record>,
    ) -> Self {
        Self::from_shared(
            rank,
            rank,
            name,
            date_time.into(),
            records.into_iter().map(Rc::new).collect(),
        )
    }

    fn from_shared(
        id: usize,
        rank: usize,
        name: String,
        date_time: Option<(i64, i64)>,
        records: Vec<Rc<Record>>,
    ) -> Self {
        let records_not_dnf = records
            .iter()
            .filter(|r| !r.solve_state().is_dnf())
            .map(Rc::clone)
            .collect();

        Self {
            id,
            rank,
            name,
            date_time,
            records,
            records_not_dnf,
        }
    }

    /// Creates a `Session` from an existing one,
    /// which records are within the specified range.
    pub fn try_from_target_range(&self, target_range: &TargetRange) -> Option<Self> {
        let records = self.records_in_target_range(target_range);

        if records.is_empty() {
            return None;
        }

        Some(Self::from_shared(
            self.id,
            self.rank,
            self.name.clone(),
            self.date_time,
            records,
        ))
    }

    /// The name of a `Session`.
    pub fn name(&self) -> &str {
        &self.name
    }

    /// The rank of a `Session`.
    pub const fn rank(&self) -> usize {
        self.rank
    }

    /// Unix seconds of the dated records' bounds, if any.
    pub const fn timestamps(&self) -> Option<(i64, i64)> {
        self.date_time
    }

    /// The start and end date-times of a `Session`,
    /// both in `chrono::DateTime`. Use `timestamps` to distinguish missing bounds from the epoch.
    pub fn date_time(&self) -> (DateTime<chrono::Utc>, DateTime<chrono::Utc>) {
        let (start, end) = self.date_time.unwrap_or_default();
        (
            DateTime::from_timestamp(start, 0).unwrap_or_default(),
            DateTime::from_timestamp(end, 0).unwrap_or_default(),
        )
    }

    /// The `Record`s of a `Session`.
    pub fn records(&self) -> &[Rc<Record>] {
        &self.records
    }

    /// The `Record`s of a `Session` that are not DNF.
    pub fn records_not_dnf(&self) -> &[Rc<Record>] {
        &self.records_not_dnf
    }

    /// The number of `Record`s.
    pub const fn record_count(&self) -> usize {
        self.records.len()
    }

    /// The number of `Record`s that are not DNF.
    pub const fn record_not_dnf_count(&self) -> usize {
        self.records_not_dnf.len()
    }
}

impl fmt::Display for Session {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[#{}] {}", self.rank(), self.name())
    }
}

impl Session {
    /// The `Record`s within the specified `TargetRange`.
    fn records_in_target_range(&self, target_range: &TargetRange) -> Vec<Rc<Record>> {
        match target_range {
            TargetRange::SolvesCount(count) => {
                let take = *count.min(&self.record_count());

                self.records()
                    .iter()
                    .skip(self.record_count().saturating_sub(take))
                    .map(Rc::clone)
                    .collect()
            }
            TargetRange::Percentage(percentage) => {
                let count = u64::try_from(self.record_count()).unwrap_or(u64::MAX);
                let take =
                    usize::try_from(count.saturating_mul(u64::from(*percentage)).div_ceil(100))
                        .unwrap_or_else(|_| self.record_count());

                self.records_in_target_range(&TargetRange::SolvesCount(take))
            }
            TargetRange::DateRange(start, end) => self
                .records()
                .iter()
                .filter(|r| {
                    let Some(local) = r.local_date_time() else {
                        return false;
                    };
                    let date = local.date_naive();
                    date >= *start && end.as_ref().is_none_or(|end| date <= *end)
                })
                .cloned()
                .collect(),
        }
    }
}

/// A group of `Record`s, with a starting time
/// and a count of the `Record`s.
pub type GroupTime = (Milliseconds, usize);
