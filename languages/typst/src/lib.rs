//! Typst as a language package's worker: `Worker::handle` takes one JSON-RPC message and
//! returns the messages to post; `glue.js` does the posting and hands over the fonts.
//! wasm-bindgen builds the glue between the two (`--target no-modules`).

use wasm_bindgen::prelude::*;

mod memory;
pub mod server;
mod words;
pub mod world;

#[wasm_bindgen]
#[derive(Default)]
pub struct Worker(server::Server);

#[wasm_bindgen]
impl Worker {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Worker {
        memory::watch();
        Worker::default()
    }

    /// Adds the faces of one font file (TrueType, OpenType or a collection).
    pub fn add_font(&mut self, data: Vec<u8>) {
        self.0.add_font(data);
    }

    /// The fonts of `family` also answer to `name`.
    pub fn add_alias(&mut self, name: &str, family: &str) {
        self.0.add_alias(name, family);
    }

    /// The reader's clock, before each message: seconds since 1970 in UTC, and how many the
    /// reader's own time is ahead of UTC.
    pub fn set_clock(&mut self, seconds: f64, ahead: f64) {
        self.0.set_clock(world::Now { seconds: seconds as i64, ahead: ahead as i64 });
    }

    /// One message in, the messages to send out, in order.
    pub fn handle(&mut self, message: &str) -> Vec<String> {
        self.0.handle(message)
    }
}
