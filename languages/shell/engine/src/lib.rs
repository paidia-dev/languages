// SPDX-License-Identifier: MIT OR Apache-2.0
//! Bashkit for the page's workers: one run of a script, and the commands the editor offers.
//!
//! Bashkit's own browser build has a JavaScript API of its own; this one keeps the script's two
//! streams in the order it wrote them, sets `$0`, the arguments and the standard input, takes
//! out the commands that need a network, and lists the files the script left.

use bashkit::{Bash, BashBuilder, Error, ExecOptions, ExecutionBudgetExceeded, ExecutionLimits};
use bashkit::{ExecutionProfile, ExecutionProfileName, FileSystem, FileType, FsLimits};
use bashkit::{LimitExceeded, MemoryLimits, StreamData};
use send_wrapper::SendWrapper;
use serde_json::{Value, json};
use std::alloc::{GlobalAlloc, Layout, System};
use std::path::{Path, PathBuf};
use std::time::Duration;
use wasm_bindgen::prelude::*;

/// Commands left out: those that reach a network; Bashkit's own inventions, which no system has,
/// so that a script that works here does not fail elsewhere for want of them; `bc`, which computes
/// in 64-bit floating point here; and `busybox`, whose help the patch takes out
/// (modules/languages/shell.nix).
const ABSENT: &[&str] = &[
    "assert", "bc", "busybox", "csv", "curl", "dotenv", "glob", "http", "json", "log", "retry",
    "semver", "template", "tomlq", "verify", "wget",
];

/// The system's allocator, which says so when the module's memory (build.rs) is full.
struct Memory;

// SAFETY: every call goes to the system's allocator as it came.
unsafe impl GlobalAlloc for Memory {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        full(unsafe { System.alloc(layout) })
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        full(unsafe { System.alloc_zeroed(layout) })
    }
    unsafe fn realloc(&self, old: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        full(unsafe { System.realloc(old, layout, size) })
    }
    unsafe fn dealloc(&self, old: *mut u8, layout: Layout) {
        unsafe { System.dealloc(old, layout) }
    }
}

#[global_allocator]
static MEMORY: Memory = Memory;

fn full(memory: *mut u8) -> *mut u8 {
    if memory.is_null() {
        wasm_bindgen::throw_str(FULL);
    }
    memory
}

const FULL: &str = "out of memory";

/// Where a script starts, with the files that go with it.
const HOME: &str = "/home/reader";

/// The host ends a run that takes too long, so nothing here counts commands or time. The bounds
/// here are each on one thing (the text of variables, a file, the output); the module's memory as
/// a whole is bounded by build.rs, and the depth of calls by the browser's stack.
fn shell() -> BashBuilder {
    const MIB: usize = 1 << 20;
    let limits = ExecutionLimits {
        max_work_units: u64::MAX,
        max_aggregate_input_bytes: u64::MAX,
        max_live_intermediate_bytes: 512 * MIB as u64,
        max_stdout_bytes: 256 * MIB,
        max_stderr_bytes: 256 * MIB,
        max_word_split_fields: 10_000_000,
        max_word_split_bytes: 256 * MIB,
        max_function_depth: 4096,
        max_subst_depth: 4096,
        max_subshell_depth: 4096,
        timeout: Duration::from_secs(24 * 60 * 60),
        ..ExecutionLimits::cli()
    };
    Bash::builder()
        .profile(ExecutionProfile::named(ExecutionProfileName::Interactive))
        .limits(limits)
        .memory_limits(MemoryLimits {
            max_total_variable_bytes: 256 * MIB,
            max_array_entries: 10_000_000,
            ..MemoryLimits::default()
        })
        .filesystem_limits(FsLimits {
            max_total_bytes: 256 * MIB as u64,
            max_file_size: 128 * MIB as u64,
            ..FsLimits::default()
        })
        .username("reader")
        .hostname("paidia")
        .cwd(HOME)
        .builtin_filter(|name| !ABSENT.contains(&name))
}

/// Entries of the script's directory listed, at most, and the bytes of each file's start.
const ENTRIES: usize = 200;
const START: usize = 2000;

/// Why a run ended, in words for the script's reader.
fn why(limit: LimitExceeded) -> String {
    match limit {
        LimitExceeded::Memory(_)
        | LimitExceeded::ExecutionBudget(ExecutionBudgetExceeded::LiveBytes { .. }) => FULL.into(),
        LimitExceeded::MaxFunctionDepth(_)
        | LimitExceeded::MaxSubstDepth(_)
        | LimitExceeded::MaxSubshellDepth(_) => "calls nested too deep".into(),
        limit => limit.to_string(),
    }
}

/// What is under `HOME` and was not there before, or changed: sorted by path, a directory before
/// what is in it. After `ENTRIES` of them, one that says that there are more.
async fn left(fs: &dyn FileSystem, given: &[(PathBuf, String)]) -> Vec<Value> {
    let mut out = Vec::new();
    let mut pending = vec![PathBuf::from(HOME)];
    while let Some(path) = pending.pop() {
        if out.len() == ENTRIES {
            out.push(json!({ "path": "", "more": true }));
            break;
        }
        let name = path
            .strip_prefix(HOME)
            .unwrap_or(&path)
            .to_string_lossy()
            .into_owned();
        // `stat` follows a link.
        if let Ok(target) = fs.read_link(&path).await {
            out.push(json!({ "path": name, "target": target.to_string_lossy() }));
            continue;
        }
        let Ok(meta) = fs.stat(&path).await else {
            continue;
        };
        match meta.file_type {
            FileType::Directory => {
                if !name.is_empty() {
                    out.push(json!({ "path": name }));
                }
                let mut entries = fs.read_dir(&path).await.unwrap_or_default();
                entries.sort_by(|a, b| b.name.cmp(&a.name));
                pending.extend(entries.into_iter().map(|entry| path.join(entry.name)));
            }
            FileType::File => {
                let bytes = fs.read_file(&path).await.unwrap_or_default();
                if given
                    .iter()
                    .any(|(p, text)| *p == path && text.as_bytes() == bytes)
                {
                    continue;
                }
                let start = &bytes[..bytes.len().min(START)];
                // A character cut at the end is not a sign of binary data.
                let text = match std::str::from_utf8(start) {
                    Ok(text) => text,
                    Err(e) if e.valid_up_to() + 3 >= START => {
                        std::str::from_utf8(&start[..e.valid_up_to()]).unwrap_or_default()
                    }
                    Err(_) => "",
                };
                let text = if text.contains('\0') { "" } else { text };
                out.push(json!({ "path": name, "size": bytes.len(), "text": text }));
            }
            FileType::Symlink | FileType::Fifo => {}
        }
    }
    // A directory that was there counts only for what is new in it.
    for i in (0..out.len()).rev() {
        let inside = |entry: Option<&Value>, dir: &str| {
            entry.is_some_and(|e| Path::new(e["path"].as_str().unwrap_or("")).starts_with(dir))
        };
        let path = out[i]["path"].as_str().unwrap_or("").to_owned();
        let there = given.iter().any(|(p, _)| p.starts_with(Path::new(HOME).join(&path)));
        if there && out[i].as_object().is_some_and(|e| e.len() == 1) && !inside(out.get(i + 1), &path)
        {
            out.remove(i);
        }
    }
    out
}

/// Runs `script` as `bash NAME ARGS…` would, `files` (a name and a text by turns) beside it.
/// `emit(stdout, stderr)` gets the bytes of each as they come. Resolves to JSON: the exit
/// `status` and the `files` the script left, or, if a limit ended the run, why it `stopped`.
/// Throws `out of memory` when the module's memory is full.
#[wasm_bindgen]
pub async fn run(
    script: String,
    name: String,
    args: Vec<String>,
    stdin: String,
    files: Vec<String>,
    emit: js_sys::Function,
) -> Result<String, JsError> {
    let emit = SendWrapper::new(emit);
    let write = move |out: &[u8], err: &[u8]| {
        let bytes = |data: &[u8]| js_sys::Uint8Array::from(data).into();
        let _ = emit.call2(&JsValue::NULL, &bytes(out), &bytes(err));
    };
    let written = write.clone();
    let options = ExecOptions::new()
        .arg0(name.clone())
        .positional(args)
        .stdin(StreamData::from(stdin))
        .streaming(Box::new(move |out, err| written(out.as_bytes(), err.as_bytes())));
    let mut bash = shell().build();
    let fs = bash.fs();
    let mut given = Vec::new();
    for pair in files.chunks_exact(2) {
        let path = Path::new(HOME).join(&pair[0]);
        if let Some(parent) = path.parent() {
            fs.mkdir(parent, true).await?;
        }
        fs.write_file(&path, pair[1].as_bytes()).await?;
        given.push((path, pair[1].clone()));
    }
    let stopped = |why: String| Ok(json!({ "stopped": why }).to_string());
    let status = match bash.exec_with_options(&script, options).await {
        Ok(result) => result.exit_code,
        Err(Error::ResourceLimit(limit)) => return stopped(why(limit)),
        // A syntax error before any command that could run.
        Err(error) => match error.syntax_report(&name, &script) {
            Some(report) => {
                write(b"", report.as_bytes());
                2
            }
            None => return stopped(error.to_string()),
        },
    };
    let files = left(fs.as_ref(), &given).await;
    Ok(json!({ "status": status, "files": files }).to_string())
}

/// The names of the commands a script can call, one to a line.
#[wasm_bindgen]
pub fn commands() -> String {
    shell().build().builtin_names().join("\n")
}
