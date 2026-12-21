// SPDX-License-Identifier: MIT OR Apache-2.0
//! Bashkit for the page's workers: one run of a script, and the commands the editor offers.
//!
//! Bashkit's own browser build has a JavaScript API of its own; this one keeps the script's two
//! streams in the order it wrote them, sets `$0`, the arguments and the standard input, takes
//! out the commands that need a network, and lists the files the script left.

use bashkit::{Bash, BashBuilder, Error, ExecOptions, ExecutionLimits, ExecutionProfile};
use bashkit::{ExecutionProfileName, FileSystem, FileType, FsLimits, MemoryLimits, StreamData};
use send_wrapper::SendWrapper;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::Duration;
use wasm_bindgen::prelude::*;

/// Commands left out: those that reach a network, Bashkit's own inventions, which no system has,
/// so that a script that works here does not fail elsewhere for want of them, and bzip2, whose
/// codec is not in the build (modules/languages/shell.nix).
const ABSENT: &[&str] = &[
    "assert", "bunzip2", "bzcat", "bzip2", "csv", "curl", "dotenv", "glob", "http", "json", "log",
    "retry", "semver", "template", "tomlq", "verify", "wget",
];

/// Where a script starts, with the files that go with it.
const HOME: &str = "/home/reader";

/// The host ends a run that takes too long, so nothing here counts commands or time; what is
/// left bounds the memory of one worker, and the depth of calls the browser's stack holds.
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

/// What is under `HOME` and was not there before, or changed: sorted by path, a directory before
/// what is in it.
async fn left(fs: &dyn FileSystem, given: &[(PathBuf, String)]) -> Vec<Value> {
    let mut out = Vec::new();
    let mut pending = vec![PathBuf::from(HOME)];
    while let Some(path) = pending.pop() {
        if out.len() == ENTRIES {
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
    out
}

/// Runs `script` as `bash NAME ARGS…` would, `files` (a name and a text by turns) beside it.
/// `emit(stdout, stderr)` gets the bytes of each as they come. Resolves to JSON: the exit
/// `status` and the `files` the script left, or, if a limit ended the run, why it `stopped`.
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
    let options = ExecOptions::new()
        .arg0(name)
        .positional(args)
        .stdin(StreamData::from(stdin))
        .streaming(Box::new(move |out, err| {
            let bytes = |data: &StreamData| js_sys::Uint8Array::from(data.as_bytes()).into();
            let _ = emit.call2(&JsValue::NULL, &bytes(out), &bytes(err));
        }));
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
    let ended = match bash.exec_with_options(&script, options).await {
        Ok(result) => {
            json!({ "status": result.exit_code, "files": left(fs.as_ref(), &given).await })
        }
        Err(Error::ResourceLimit(limit)) => json!({ "stopped": limit.to_string() }),
        Err(error) => json!({ "stopped": error.to_string() }),
    };
    Ok(ended.to_string())
}

/// The names of the commands a script can call, one to a line.
#[wasm_bindgen]
pub fn commands() -> String {
    shell().build().builtin_names().join("\n")
}
