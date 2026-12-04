//! Gleam's compiler for the browser, behind a small JSON interface
//! (languages/gleam, the framework's docs/plan.md D44).
//!
//! `gleam-core` is the compiler itself, as the pinned release has it. Its own
//! `compiler-wasm` crate hands back errors as text; this crate keeps their
//! spans, so the editor can underline them, and keeps the typed syntax tree,
//! so it can answer hover and completion.
//!
//! The program is one module, `main`, in a package of its own. The standard
//! library, `gleam_stdlib`, is a package the compiler analyses once
//! (`load_stdlib`) and keeps the interfaces of: each program is then analysed
//! against them, as `gleam build` does against a dependency.

mod filesystem;
mod intelligence;
mod position;

use camino::{Utf8Path, Utf8PathBuf};
use ecow::EcoString;
use gleam_core::{
    Error,
    analyse::TargetSupport,
    build::{
        ErlangOutput, Mode, NullTelemetry, Outcome, PackageCompiler, StaleTracker, Target,
        TargetCodegenConfiguration,
    },
    config::PackageConfig,
    diagnostic::{Diagnostic, Level},
    error::DefinedModuleOrigin,
    io::{FileSystemReader, FileSystemWriter},
    requirement::Requirement,
    type_::ModuleInterface,
    uid::UniqueIdGenerator,
    warning::{VectorWarningEmitterIO, WarningEmitter},
};
use hexpm::version::Version;
use serde::Serialize;
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
};
use wasm_bindgen::prelude::*;

use filesystem::WasmFileSystem;
use position::Positions;

const STDLIB: &str = "gleam_stdlib";
const APP: &str = "main";
const APP_SOURCE: &str = "/app/src/main.gleam";

/// What the analysis of the standard library leaves behind.
struct Stdlib {
    interfaces: imbl::HashMap<EcoString, ModuleInterface>,
    defined: imbl::HashMap<EcoString, DefinedModuleOrigin>,
}

/// The last program analysed, with what hover and completion need of it.
pub(crate) struct Analysed {
    pub source: String,
    pub module: Option<gleam_core::build::Module>,
}

// A panic is a WebAssembly trap: destructors do not run, so a `RefCell` borrowed
// at that moment stays borrowed. Nothing here is held across a call that can
// panic: the library is a shared `Rc`, and `LAST` is taken out while hover and
// completion read it and put back after.
thread_local! {
    static FILES: WasmFileSystem = WasmFileSystem::default();
    static STDLIB_STATE: RefCell<Option<Rc<Stdlib>>> = const { RefCell::new(None) };
    static LAST: Cell<Option<Analysed>> = const { Cell::new(None) };
}

/// Reports a panic in the compiler to the page's console.
#[wasm_bindgen]
pub fn initialise_panic_hook() {
    #[cfg(target_arch = "wasm32")]
    console_error_panic_hook::set_once();
}

fn stdlib() -> Option<Rc<Stdlib>> {
    STDLIB_STATE.with(|s| s.borrow().clone())
}

fn files() -> WasmFileSystem {
    FILES.with(Clone::clone)
}

fn config(name: &str, target: Target) -> Result<PackageConfig, String> {
    let mut config = PackageConfig {
        name: name.into(),
        version: Version::new(1, 0, 0),
        target,
        ..PackageConfig::default()
    };
    if name == APP {
        config.dependencies.insert(
            STDLIB.into(),
            Requirement::hex(">= 1.0.0").map_err(|e| e.pretty_string())?,
        );
    }
    Ok(config)
}

type Compiled = Outcome<gleam_core::build::package_compiler::Compiled, Error>;

/// One package compile, against the interfaces it is given (and adds to).
#[allow(clippy::too_many_arguments)]
fn compile_package(
    config: &PackageConfig,
    root: &str,
    out: &str,
    target: Target,
    codegen: bool,
    interfaces: &mut imbl::HashMap<EcoString, ModuleInterface>,
    defined: &mut imbl::HashMap<EcoString, DefinedModuleOrigin>,
    warnings: &VectorWarningEmitterIO,
) -> Compiled {
    let codegen_target = match target {
        Target::Erlang => TargetCodegenConfiguration::Erlang {
            app_file: None,
            output: ErlangOutput::Textual,
        },
        Target::JavaScript => TargetCodegenConfiguration::JavaScript {
            emit_typescript_definitions: false,
            emit_source_maps: false,
            prelude_location: Utf8PathBuf::from("../prelude.mjs"),
        },
    };
    let root = Utf8PathBuf::from(root);
    let out = Utf8PathBuf::from(out);
    let lib = Utf8PathBuf::from("/lib");
    let mut compiler = PackageCompiler::new(
        config,
        Mode::Dev,
        &root,
        &out,
        &lib,
        &codegen_target,
        UniqueIdGenerator::new(),
        files(),
    );
    compiler.write_entrypoint = false;
    compiler.write_metadata = false;
    compiler.perform_codegen = codegen;
    // The files are in memory: there is nothing for the copier to copy.
    compiler.copy_native_files = false;
    compiler.target_support = TargetSupport::Enforced;
    let emitter = WarningEmitter::new(Rc::new(warnings.clone()));
    compiler.compile(
        &emitter,
        interfaces,
        defined,
        &mut StaleTracker::default(),
        &mut HashSet::new(),
        &NullTelemetry,
    )
}

/// The prelude's JavaScript: what `gleam.mjs` re-exports.
#[wasm_bindgen]
pub fn prelude() -> String {
    gleam_core::javascript::PRELUDE.to_string()
}

/// Analyses the standard library's sources, a JSON object of path (below
/// `src/`, as `gleam/list.gleam`) to text, and keeps what programs need to be
/// checked against it. With `codegen`, answers the JavaScript of each module as
/// a JSON object of path (`gleam/list.mjs`) to text; otherwise `{}`.
#[wasm_bindgen]
pub fn load_stdlib(sources: &str, codegen: bool) -> Result<String, String> {
    let sources: HashMap<String, String> =
        serde_json::from_str(sources).map_err(|e| e.to_string())?;
    let fs = files();
    fs.reset();
    for (path, text) in &sources {
        fs.write(&Utf8PathBuf::from(format!("/stdlib/src/{path}")), text)
            .map_err(|e| e.pretty_string())?;
    }
    let config = config(STDLIB, Target::JavaScript)?;
    let mut interfaces = imbl::HashMap::new();
    let mut defined = imbl::HashMap::new();
    let warnings = VectorWarningEmitterIO::new();
    let compiled = compile_package(
        &config,
        "/stdlib",
        "/build/gleam_stdlib",
        Target::JavaScript,
        codegen,
        &mut interfaces,
        &mut defined,
        &warnings,
    )
    .into_result()
    .map_err(|e| e.pretty_string())?;

    let mut javascript = HashMap::new();
    if codegen {
        for module in &compiled.modules {
            let path = format!("/build/gleam_stdlib/{}.mjs", module.name);
            let text = fs
                .read(Utf8Path::new(&path))
                .map_err(|e| e.pretty_string())?;
            javascript.insert(format!("{}.mjs", module.name), text);
        }
    }
    fs.reset();
    STDLIB_STATE.with(|s| *s.borrow_mut() = Some(Rc::new(Stdlib { interfaces, defined })));
    // Loading again is how the page recovers from a panic: nothing of an
    // earlier program may remain.
    LAST.set(None);
    serde_json::to_string(&javascript).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct Point {
    line: u32,
    character: u32,
}

#[derive(Serialize)]
struct Range {
    start: Point,
    end: Point,
}

#[derive(Serialize)]
struct Problem {
    range: Range,
    severity: u8,
    message: String,
}

#[derive(Serialize, Default)]
struct Analysis {
    /// No error: the program type-checks (for the target asked).
    ok: bool,
    diagnostics: Vec<Problem>,
    /// The generated code, when the target asked for it and there is no error.
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
}

fn problem(diagnostic: &Diagnostic, source: &str, positions: &Positions) -> Problem {
    let (span, label) = match &diagnostic.location {
        Some(location) if location.path == APP_SOURCE => {
            (Some(location.label.span), location.label.text.clone())
        }
        _ => (None, None),
    };
    let mut message = diagnostic.title.clone();
    for part in [Some(&diagnostic.text), label.as_ref(), diagnostic.hint.as_ref()]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
    {
        message.push_str("\n\n");
        message.push_str(part.trim_end());
    }
    let (start, end) = match span {
        Some(span) => (span.start as usize, span.end as usize),
        // No place of its own: the first line.
        None => (0, source.find('\n').unwrap_or(source.len())),
    };
    Problem {
        range: Range {
            start: positions.point(source, start),
            end: positions.point(source, end),
        },
        severity: match diagnostic.level {
            Level::Error => 1,
            Level::Warning => 2,
        },
        message,
    }
}

/// Analyses `source`, the program (`main.gleam`), for `target`: `check` (types
/// only), `javascript` or `erlang`. Answers a JSON `Analysis`.
#[wasm_bindgen]
pub fn analyse(source: &str, target: &str) -> Result<String, String> {
    let (target, codegen) = match target {
        "check" => (Target::JavaScript, false),
        "javascript" => (Target::JavaScript, true),
        "erlang" => (Target::Erlang, true),
        other => return Err(format!("unknown target `{other}`")),
    };
    let stdlib = stdlib().ok_or("the standard library is not loaded")?;
    let (mut interfaces, mut defined) = (stdlib.interfaces.clone(), stdlib.defined.clone());

    let fs = files();
    fs.write(&Utf8PathBuf::from(APP_SOURCE), source)
        .map_err(|e| e.pretty_string())?;
    // Output of an earlier run must not be mistaken for this one's.
    let build = Utf8PathBuf::from("/build/main");
    if fs.is_directory(&build) {
        fs.delete_directory(&build).map_err(|e| e.pretty_string())?;
    }
    let config = config(APP, target)?;
    let warnings = VectorWarningEmitterIO::new();
    let outcome = compile_package(
        &config,
        "/app",
        "/build/main",
        target,
        codegen,
        &mut interfaces,
        &mut defined,
        &warnings,
    );

    let positions = Positions::new(source);
    let mut analysis = Analysis::default();
    let (modules, error) = match outcome {
        Outcome::Ok(compiled) => (compiled.modules, None),
        Outcome::PartialFailure(compiled, error) => (compiled.modules, Some(error)),
        Outcome::TotalFailure(error) => (Vec::new(), Some(error)),
    };
    if let Some(error) = &error {
        analysis.diagnostics.extend(
            error
                .to_diagnostics()
                .iter()
                .map(|d| problem(d, source, &positions)),
        );
    }
    analysis.diagnostics.extend(
        warnings
            .take()
            .iter()
            .map(|w| problem(&w.to_diagnostic(), source, &positions)),
    );
    analysis.ok = error.is_none();
    if analysis.ok && codegen {
        let path = match target {
            Target::JavaScript => "/build/main/main.mjs".to_string(),
            Target::Erlang => "/build/main/_gleam_artefacts/main.erl".to_string(),
        };
        analysis.code = fs.read(Utf8Path::new(&path)).ok();
    }
    let module = modules.into_iter().find(|m| m.name == APP);
    LAST.set(Some(Analysed {
        source: source.to_string(),
        module,
    }));
    serde_json::to_string(&analysis).map_err(|e| e.to_string())
}

/// Hover at a position of the last program analysed: a JSON object with the
/// Markdown to show and the range it is about, or `""`.
#[wasm_bindgen]
pub fn hover(line: u32, character: u32) -> String {
    let Some(analysed) = LAST.take() else {
        return String::new();
    };
    let answer = intelligence::hover(&analysed, line, character).unwrap_or_default();
    LAST.set(Some(analysed));
    answer
}

/// Completion items at a position of the last program analysed: a JSON array.
#[wasm_bindgen]
pub fn completion(line: u32, character: u32) -> String {
    let (Some(stdlib), Some(analysed)) = (stdlib(), LAST.take()) else {
        return "[]".to_string();
    };
    let answer = intelligence::completion(&stdlib.interfaces, &analysed, line, character);
    LAST.set(Some(analysed));
    answer
}
