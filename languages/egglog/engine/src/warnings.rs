//! egglog's warnings, which it writes to the `log` crate. Its command shows them by default, and
//! so do the workers.

use std::cell::RefCell;

use log::{LevelFilter, Log, Metadata, Record};

thread_local! {
    static HELD: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

struct Hold;

impl Log for Hold {
    fn enabled(&self, _: &Metadata) -> bool {
        true
    }

    fn log(&self, record: &Record) {
        HELD.with_borrow_mut(|held| held.push(record.args().to_string()));
    }

    fn flush(&self) {}
}

/// Holds warnings from now on, and drops those held.
pub fn hold() {
    // The second call finds the logger set.
    let _ = log::set_logger(&Hold);
    log::set_max_level(LevelFilter::Warn);
    take();
}

/// The warnings since the last call.
pub fn take() -> Vec<String> {
    HELD.take()
}
