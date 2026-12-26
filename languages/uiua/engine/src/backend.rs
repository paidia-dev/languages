//! What a program can reach: its output, the reader's input text, the clock. No files, sound,
//! network or processes: `SysBackend`'s own answers say so.

use std::{
    any::Any,
    sync::atomic::{AtomicBool, Ordering},
    sync::Mutex,
};

use uiua::{SysBackend, Value};

use crate::image;

type Write = Box<dyn Fn(u32, &str)>;

pub const STDOUT: u32 = 1;
pub const STDERR: u32 = 2;
/// A picture, as SVG, among what the program prints.
pub const PICTURE: u32 = 3;

pub struct Backend {
    write: Write,
    /// The bytes of a character that a write to stdout or stderr ended in the middle of.
    partial: Mutex<[Vec<u8>; 2]>,
    /// The reader's input, and how much of it is read.
    stdin: Mutex<(Vec<u8>, usize)>,
    enabled: AtomicBool,
    /// What is added to Uiua's clock, which in a browser counts from when the worker began, for the
    /// seconds since 1970.
    epoch: f64,
}

/// The seconds since 1970.
#[cfg(target_arch = "wasm32")]
fn unix_time() -> f64 {
    js_sys::Date::now() / 1000.0
}
#[cfg(not(target_arch = "wasm32"))]
fn unix_time() -> f64 {
    uiua::now()
}

// The module has one thread: nothing else can hold the callback.
unsafe impl Send for Backend {}
unsafe impl Sync for Backend {}

impl Backend {
    pub fn new(stdin: &str, write: impl Fn(u32, &str) + 'static) -> Self {
        Self {
            write: Box::new(write),
            partial: Mutex::default(),
            stdin: Mutex::new((stdin.as_bytes().to_vec(), 0)),
            enabled: AtomicBool::new(true),
            epoch: unix_time() - uiua::now(),
        }
    }

    pub fn print(&self, stream: u32, text: &str) {
        if self.output_enabled() {
            self.print_partial(stream);
            (self.write)(stream, text);
        }
    }

    fn print_bytes(&self, stream: u32, bytes: &[u8]) {
        if !self.output_enabled() {
            return;
        }
        let mut partial = self.partial.lock().unwrap();
        let held = &mut partial[stream as usize - 1];
        held.extend_from_slice(bytes);
        let begun = held.split_off(held.len() - unfinished(held));
        let whole = std::mem::replace(held, begun);
        if !whole.is_empty() {
            (self.write)(stream, &String::from_utf8_lossy(&whole));
        }
    }

    /// Prints the bytes held, which nothing completes any more.
    fn print_partial(&self, stream: u32) {
        let held = std::mem::take(&mut self.partial.lock().unwrap()[stream as usize - 1]);
        if !held.is_empty() {
            (self.write)(stream, &String::from_utf8_lossy(&held));
        }
    }

    /// The program has ended.
    pub fn end(&self) {
        self.print_partial(STDOUT);
        self.print_partial(STDERR);
    }
}

/// How many bytes at the end of `bytes` begin a character that is not whole yet.
fn unfinished(bytes: &[u8]) -> usize {
    (1..=bytes.len().min(3))
        .find(|n| {
            std::str::from_utf8(&bytes[bytes.len() - n..])
                .is_err_and(|e| e.valid_up_to() == 0 && e.error_len().is_none())
        })
        .unwrap_or(0)
}

impl SysBackend for Backend {
    fn any(&self) -> &dyn Any {
        self
    }
    fn any_mut(&mut self) -> &mut dyn Any {
        self
    }
    fn output_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }
    fn set_output_enabled(&self, enabled: bool) -> bool {
        self.enabled.swap(enabled, Ordering::Relaxed)
    }
    fn print_str_stdout(&self, s: &str) -> Result<(), String> {
        self.print(STDOUT, s);
        Ok(())
    }
    fn print_bytes_stdout(&self, bytes: &[u8]) -> Result<(), String> {
        self.print_bytes(STDOUT, bytes);
        Ok(())
    }
    fn print_str_stderr(&self, s: &str) -> Result<(), String> {
        self.print(STDERR, s);
        Ok(())
    }
    fn print_bytes_stderr(&self, bytes: &[u8]) -> Result<(), String> {
        self.print_bytes(STDERR, bytes);
        Ok(())
    }
    fn print_str_trace(&self, s: &str) {
        self.print(STDERR, s);
    }
    fn exit(&self, status: i32) -> Result<(), String> {
        // Nothing of the program runs after it, not even a `try`: the exception ends the module.
        self.end();
        wasm_bindgen::throw_val(status.into())
    }
    fn scan_line_stdin(&self) -> Result<Option<String>, String> {
        let mut stdin = self.stdin.lock().unwrap();
        let (bytes, at) = &mut *stdin;
        if *at >= bytes.len() {
            return Ok(None);
        }
        let rest = &bytes[*at..];
        let (line, taken) = match rest.iter().position(|&b| b == b'\n') {
            Some(end) => (&rest[..end], end + 1),
            None => (rest, rest.len()),
        };
        let line = String::from_utf8_lossy(line.strip_suffix(b"\r").unwrap_or(line)).into_owned();
        *at += taken;
        Ok(Some(line))
    }
    fn scan_stdin(&self, count: Option<usize>) -> Result<Vec<u8>, String> {
        let mut stdin = self.stdin.lock().unwrap();
        let (bytes, at) = &mut *stdin;
        let end = count.map_or(bytes.len(), |n| at.saturating_add(n).min(bytes.len()));
        let read = bytes[*at..end].to_vec();
        *at = end;
        Ok(read)
    }
    fn now(&self) -> f64 {
        self.epoch + uiua::now()
    }
    fn show_array(&self, value: &Value) -> Result<(), String> {
        if value.shape.contains(&0) {
            return Err("&ims was given an array without elements, which has no picture".into());
        }
        let Some(svg) = image::picture(value) else {
            return Err(format!(
                "&ims shows numbers from 0 to 1 of rank 2, or of rank 3 with 1 to 4 channels last, not a rank-{} {} array",
                value.rank(),
                value.type_name(),
            ));
        };
        self.print_partial(STDOUT);
        self.print_partial(STDERR);
        if self.output_enabled() {
            (self.write)(PICTURE, &svg);
        }
        Ok(())
    }
    fn sleep(&self, seconds: f64) -> Result<(), String> {
        // A worker cannot block without shared memory: it waits by the clock.
        let end = uiua::now() + seconds;
        while uiua::now() < end {}
        Ok(())
    }
}
