//! The caret's blink, as a clock with no timer of its own.
//!
//! Obsidian's editor is CodeMirror 6, whose caret blinks on a
//! `cursorBlinkRate` of 1200 ms for the whole cycle: shown for the first
//! half, hidden for the second, and started over -- shown at once -- by any
//! change to the selection or the text, and by the editor taking focus. An
//! editor without focus draws no caret, so there is nothing to blink.
//!
//! [`Blink`] decides, for one frame, whether the caret is drawn and when the
//! next frame that changes that is due. The view asks it at every frame with
//! a key that changes whenever the caret moved or the text changed, and with
//! whether the caret is live (its field focused in the active window); the
//! view's timer only has to wake at [`Blink::next_toggle`] and ask for a
//! frame. Nothing here reads a clock: the time is passed in, so the phases
//! can be tested without a window.

use std::time::{Duration, Instant};

/// CodeMirror's default `cursorBlinkRate`: the whole cycle, on then off.
pub const CYCLE: Duration = Duration::from_millis(1200);

/// The cycle `SCORIA_CARET_BLINK` asks for: whole milliseconds, `0` for a
/// caret that never blinks (what a recording or a screenshot wants), and
/// CodeMirror's default when it is unset or not a number.
pub fn cycle_from_env(value: Option<&str>) -> Duration {
    value
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map_or(CYCLE, Duration::from_millis)
}

/// One field's blink. See the module documentation.
#[derive(Debug, Clone)]
pub struct Blink {
    /// The whole cycle; zero is a caret that never blinks.
    cycle: Duration,
    /// When the current run of blinking started (the caret shown), or
    /// `None` while the caret is not live and so not blinking.
    since: Option<Instant>,
    /// The caret as the last frame saw it.
    key: Option<u64>,
}

impl Default for Blink {
    fn default() -> Blink {
        Blink::new(CYCLE)
    }
}

impl Blink {
    /// A blink of `cycle`, on for the first half and off for the second.
    /// A zero cycle never blinks.
    pub fn new(cycle: Duration) -> Blink {
        Blink {
            cycle,
            since: None,
            key: None,
        }
    }

    /// The cycle this blinks on.
    pub fn cycle(&self) -> Duration {
        self.cycle
    }

    /// One frame's look at the caret: whether it is drawn. `key` is
    /// anything that changes whenever the caret moves or the text it sits
    /// in changes; a new key starts the blink over with the caret shown.
    /// `live` is whether the caret's field has the keyboard in the active
    /// window: a caret that is not live does not blink, and a run starts
    /// over when it becomes live again. The caret is shown whenever it does
    /// not blink; whether a field without focus draws one at all is the
    /// host's business.
    pub fn frame(&mut self, key: u64, live: bool, now: Instant) -> bool {
        let moved = self.key != Some(key);
        self.key = Some(key);
        if !live || self.cycle.is_zero() {
            self.since = None;
            return true;
        }
        if moved || self.since.is_none() {
            self.since = Some(now);
        }
        self.visible_at(now)
    }

    /// Starts the blink over with the caret shown, for a change the key
    /// cannot see: a click that puts the caret back where it was.
    pub fn restart(&mut self, now: Instant) {
        if self.since.is_some() {
            self.since = Some(now);
        }
    }

    /// When the current run started, or `None` while the caret is not
    /// blinking. A view's timer belongs to one run: a new value here is a
    /// new timer.
    pub fn since(&self) -> Option<Instant> {
        self.since
    }

    /// Whether the caret is drawn at `now`, without taking a frame.
    pub fn visible_at(&self, now: Instant) -> bool {
        match self.since {
            None => true,
            Some(since) => half_cycles(since, now, self.cycle).is_multiple_of(2),
        }
    }

    /// The first moment after `now` at which the caret turns on or off, or
    /// `None` while it is not blinking. A timer that woke a little early
    /// gets the same moment back, a little nearer.
    pub fn next_toggle(&self, now: Instant) -> Option<Instant> {
        let since = self.since?;
        let half = self.cycle / 2;
        let n = half_cycles(since, now, self.cycle) + 1;
        Some(since + half * u32::try_from(n).unwrap_or(u32::MAX))
    }
}

/// How many whole half cycles have passed between `since` and `now`.
fn half_cycles(since: Instant, now: Instant, cycle: Duration) -> u128 {
    let half = (cycle / 2).as_nanos().max(1);
    now.saturating_duration_since(since).as_nanos() / half
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(n: u64) -> Duration {
        Duration::from_millis(n)
    }

    #[test]
    fn shown_for_the_first_half_and_hidden_for_the_second() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        assert!(b.frame(1, true, t0));
        assert!(b.frame(1, true, t0 + ms(599)));
        assert!(!b.frame(1, true, t0 + ms(600)));
        assert!(!b.frame(1, true, t0 + ms(1199)));
        assert!(b.frame(1, true, t0 + ms(1200)));
        assert!(!b.frame(1, true, t0 + ms(1800)));
        assert!(b.frame(1, true, t0 + ms(60_000)));
    }

    #[test]
    fn a_moved_caret_starts_over_shown() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        b.frame(1, true, t0);
        assert!(!b.frame(1, true, t0 + ms(700)));
        // Typed, or moved: shown at once, and for a whole half from there.
        assert!(b.frame(2, true, t0 + ms(700)));
        assert!(b.frame(2, true, t0 + ms(1299)));
        assert!(!b.frame(2, true, t0 + ms(1300)));
    }

    #[test]
    fn a_restart_shows_the_caret_where_it_was() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        b.frame(1, true, t0);
        b.restart(t0 + ms(900));
        assert!(b.frame(1, true, t0 + ms(900)));
        assert!(!b.frame(1, true, t0 + ms(1500)));
    }

    #[test]
    fn a_caret_that_is_not_live_is_shown_and_does_not_blink() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        assert!(b.frame(1, false, t0 + ms(700)));
        assert_eq!(b.since(), None);
        assert_eq!(b.next_toggle(t0 + ms(700)), None);
        // Restarting a caret that is not blinking starts nothing.
        b.restart(t0 + ms(800));
        assert_eq!(b.since(), None);
    }

    #[test]
    fn focus_regained_starts_a_new_run() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        b.frame(1, true, t0);
        assert!(!b.frame(1, true, t0 + ms(700)));
        b.frame(1, false, t0 + ms(800));
        // The same caret, focused again: shown, on a run of its own.
        assert!(b.frame(1, true, t0 + ms(1500)));
        assert_eq!(b.since(), Some(t0 + ms(1500)));
        assert!(!b.frame(1, true, t0 + ms(2100)));
    }

    #[test]
    fn a_zero_cycle_never_blinks() {
        let t0 = Instant::now();
        let mut b = Blink::new(Duration::ZERO);
        for n in 0..10 {
            assert!(b.frame(1, true, t0 + ms(n * 300)));
        }
        assert_eq!(b.next_toggle(t0), None);
    }

    #[test]
    fn the_next_toggle_is_the_next_half_boundary() {
        let t0 = Instant::now();
        let mut b = Blink::default();
        b.frame(1, true, t0);
        assert_eq!(b.next_toggle(t0), Some(t0 + ms(600)));
        assert_eq!(b.next_toggle(t0 + ms(599)), Some(t0 + ms(600)));
        assert_eq!(b.next_toggle(t0 + ms(600)), Some(t0 + ms(1200)));
        assert_eq!(b.next_toggle(t0 + ms(1250)), Some(t0 + ms(1800)));
        // A frame at the toggle shows the new phase, so a timer that wakes
        // at it and asks for a frame turns the caret over.
        let at = b.next_toggle(t0).unwrap();
        assert!(!b.frame(1, true, at));
    }

    #[test]
    fn the_environment_sets_the_cycle() {
        assert_eq!(cycle_from_env(None), CYCLE);
        assert_eq!(cycle_from_env(Some("0")), Duration::ZERO);
        assert_eq!(cycle_from_env(Some(" 530 ")), ms(530));
        assert_eq!(cycle_from_env(Some("fast")), CYCLE);
        assert_eq!(cycle_from_env(Some("-1")), CYCLE);
    }

    #[test]
    fn an_odd_cycle_still_toggles_at_each_half() {
        let t0 = Instant::now();
        let mut b = Blink::new(ms(1001));
        b.frame(1, true, t0);
        let first = b.next_toggle(t0).unwrap();
        assert_eq!(first, t0 + Duration::from_micros(500_500));
        assert!(!b.frame(1, true, first));
        assert!(b.frame(1, true, b.next_toggle(first).unwrap()));
    }
}
