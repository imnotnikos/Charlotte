//! Which tabs you keep coming back to. The memory saver keeps those the longest.
use std::time::{Duration, Instant};

/// A shorter look, such as passing by with Ctrl+Tab, isn't a visit.
const VISIT: Duration = Duration::from_secs(1);

pub struct Usage {
    /// Every visit adds one, and the total halves with each `half_life` since the tab was left.
    score: f32,
    pub left: Instant,
    shown: Option<Instant>,
}

impl Usage {
    pub fn new(now: Instant) -> Self {
        Self { score: 0.0, left: now, shown: None }
    }

    pub fn show(&mut self, now: Instant) {
        self.shown.get_or_insert(now);
    }

    pub fn leave(&mut self, now: Instant, half_life: Duration) {
        if let Some(shown) = self.shown.take() {
            let visit = if now - shown >= VISIT { 1.0 } else { 0.0 };
            self.score = self.score(now, half_life) + visit;
            self.left = now;
        }
    }

    pub fn score(&self, now: Instant, half_life: Duration) -> f32 {
        self.score * 0.5_f32.powf((now - self.left).as_secs_f32() / half_life.as_secs_f32())
    }

    /// How long the score stays above that of a single visit. Zero for a tab you never came back to.
    pub fn stay(&self, now: Instant, half_life: Duration) -> Duration {
        half_life.mul_f32(self.score(now, half_life).max(1.0).log2())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn favors_tabs_you_come_back_to() {
        let (start, half) = (Instant::now(), Duration::from_secs(1800));
        let at = |seconds| start + Duration::from_secs(seconds);
        let visit = |tab: &mut Usage, from, to| {
            tab.show(at(from));
            tab.leave(at(to), half);
        };
        let (mut once, mut often, mut passed) = (Usage::new(start), Usage::new(start), Usage::new(start));
        visit(&mut once, 0, 600);
        for minute in 1..5 {
            visit(&mut often, minute * 60, minute * 60 + 5);
        }
        passed.show(start);
        passed.leave(start + Duration::from_millis(300), half);
        assert_eq!(once.stay(at(600), half), Duration::ZERO);
        assert_eq!(passed.score(at(600), half), 0.0);
        assert!(often.score(at(600), half) > once.score(at(600), half));
        // About two half-lives for four visits, and then it's like any other tab.
        assert!((3000..3700).contains(&often.stay(at(245), half).as_secs()));
        assert_eq!(often.stay(at(4 * 3600), half), Duration::ZERO);
    }
}
