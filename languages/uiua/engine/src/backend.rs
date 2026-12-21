//! What a program can reach: its output, the reader's input text, the clock. No files, sound,
//! network or processes: `SysBackend`'s own answers say so.

use std::{
    any::Any,
    sync::atomic::{AtomicBool, Ordering},
    sync::Mutex,
};

use uiua::SysBackend;

type Write = Box<dyn Fn(u32, &str)>;

pub struct Backend {
    write: Write,
    /// The reader's input, and how much of it is read.
    stdin: Mutex<(Vec<u8>, usize)>,
    enabled: AtomicBool,
}

// The module has one thread: nothing else can hold the callback.
unsafe impl Send for Backend {}
unsafe impl Sync for Backend {}

impl Backend {
    pub fn new(stdin: &str, write: impl Fn(u32, &str) + 'static) -> Self {
        Self {
            write: Box::new(write),
            stdin: Mutex::new((stdin.as_bytes().to_vec(), 0)),
            enabled: AtomicBool::new(true),
        }
    }

    fn print(&self, stream: u32, text: &str) -> Result<(), String> {
        if self.output_enabled() {
            (self.write)(stream, text);
        }
        Ok(())
    }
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
        self.print(1, s)
    }
    fn print_bytes_stdout(&self, bytes: &[u8]) -> Result<(), String> {
        self.print(1, &String::from_utf8_lossy(bytes))
    }
    fn print_str_stderr(&self, s: &str) -> Result<(), String> {
        self.print(2, s)
    }
    fn print_bytes_stderr(&self, bytes: &[u8]) -> Result<(), String> {
        self.print(2, &String::from_utf8_lossy(bytes))
    }
    fn print_str_trace(&self, s: &str) {
        let _ = self.print(2, s);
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
    fn sleep(&self, seconds: f64) -> Result<(), String> {
        // A worker cannot block without shared memory: it waits by the clock.
        let end = uiua::now() + seconds;
        while uiua::now() < end {}
        Ok(())
    }
}
