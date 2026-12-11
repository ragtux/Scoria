//! The caret's blink, wired to gpui: the clock is [`scoria_text::blink`],
//! and this is the timer that wakes the view when the caret turns over.
//!
//! Every field that draws a caret -- the editor (Live Preview, source mode
//! and Vim's block, a canvas card's editor, and the inline title, property
//! and table-cell fields it hosts), [`crate::text_input::TextInput`] and the
//! [`crate::inline_field`] renames -- keeps one [`CaretBlink`] and asks it
//! at each frame whether to draw the caret. The timer runs only while a
//! caret blinks, which is only while its field is focused in the active
//! window, and it stops on its own once the view has stopped being drawn
//! (a tab sent to the background keeps its focus handle but paints
//! nothing), so an app with nothing focused does no repaint work at all.
//!
//! `SCORIA_CARET_BLINK` sets the cycle in milliseconds; `0` keeps the caret
//! solid, which is what the README recordings run with so a frame never
//! catches the caret in its off half.

use gpui::{Context, Task};
use std::cell::Cell;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::rc::Rc;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use scoria_text::blink::{cycle_from_env, Blink};

/// The cycle every caret blinks on, read once from `SCORIA_CARET_BLINK`.
fn cycle() -> Duration {
    static CYCLE: OnceLock<Duration> = OnceLock::new();
    *CYCLE.get_or_init(|| cycle_from_env(std::env::var("SCORIA_CARET_BLINK").ok().as_deref()))
}

/// What a caret's key is made of, folded into the one number
/// [`CaretBlink::frame`] compares.
pub fn key(parts: impl Hash) -> u64 {
    let mut hasher = DefaultHasher::new();
    parts.hash(&mut hasher);
    hasher.finish()
}

/// One field's blink and the timer behind it.
pub struct CaretBlink {
    blink: Blink,
    /// The run of blinking `timer` was started for.
    run: Option<Instant>,
    /// A frame asked about the caret since the timer last woke. A wake that
    /// finds no frame came of the last one stops the timer: the view is not
    /// on screen.
    drawn: Rc<Cell<bool>>,
    /// The timer is going; it clears this when it stops on its own.
    ticking: Rc<Cell<bool>>,
    timer: Option<Task<()>>,
}

impl Default for CaretBlink {
    fn default() -> CaretBlink {
        CaretBlink {
            blink: Blink::new(cycle()),
            run: None,
            drawn: Rc::new(Cell::new(false)),
            ticking: Rc::new(Cell::new(false)),
            timer: None,
        }
    }
}

impl CaretBlink {
    /// Whether the caret is drawn this frame. `key` changes whenever the
    /// caret moves or its text changes (see [`key`]), which shows the caret
    /// and starts the blink over; `live` is whether the field has the
    /// keyboard in the active window. Call it from the view's prepaint,
    /// every frame the caret could be drawn in.
    pub fn frame<V: 'static>(&mut self, key: u64, live: bool, cx: &mut Context<V>) -> bool {
        let shown = self.blink.frame(key, live, Instant::now());
        self.drawn.set(true);
        let run = self.blink.since();
        if run != self.run || (run.is_some() && !self.ticking.get()) {
            self.run = run;
            // Dropping the old timer cancels it.
            self.timer = run.map(|_| self.start(cx));
        }
        shown
    }

    /// Shows the caret and starts the blink over, for what the key cannot
    /// see: a click that lands the caret where it already was. The next
    /// frame starts a timer for the new run; the caller asks for that frame.
    pub fn restart(&mut self) {
        self.blink.restart(Instant::now());
    }

    fn start<V: 'static>(&self, cx: &mut Context<V>) -> Task<()> {
        let blink = self.blink.clone();
        let drawn = self.drawn.clone();
        let ticking = self.ticking.clone();
        ticking.set(true);
        cx.spawn(async move |this, cx| {
            loop {
                let now = Instant::now();
                let Some(next) = blink.next_toggle(now) else {
                    break;
                };
                cx.background_executor()
                    .timer(next.saturating_duration_since(now))
                    .await;
                if !drawn.replace(false) {
                    break;
                }
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    break;
                }
            }
            ticking.set(false);
        })
    }
}
