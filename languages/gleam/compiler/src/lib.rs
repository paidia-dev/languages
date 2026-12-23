//! Gleam's compiler and its language server for the browser, behind a small
//! JSON interface (languages/gleam; the framework's docs/plan.md D44, L29).
//!
//! The language worker runs Gleam's own language server (`server.rs`). The
//! run worker calls `gleam-core`, the compiler itself, as the pinned release
//! has it: its own `compiler-wasm` crate hands back errors as text, and this
//! crate keeps their spans, so a run's diagnostics have their places.
//!
//! For a run, the program is one module, `main`, in a package of its own; the
//! page's tests, if there are any, are its module `main_test` in `test/`. The
//! standard library, `gleam_stdlib`, is a package the compiler analyses once
//! (`load_stdlib`) and keeps the interfaces of, as are the libraries a site added
//! (`load_library`): each program is then analysed against them, as `gleam build`
//! does against a dependency.

mod filesystem;
mod position;
mod server;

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
    type_::{ModuleInterface, ValueConstructorVariant},
    uid::UniqueIdGenerator,
    warning::{VectorWarningEmitterIO, WarningEmitter},
};
use hexpm::version::Version;
use serde::Serialize;
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
};
use wasm_bindgen::prelude::*;

use filesystem::WasmFileSystem;
use position::Positions;

const STDLIB: &str = "gleam_stdlib";
const APP: &str = "main";
const APP_SOURCE: &str = "/app/src/main.gleam";
const TESTS: &str = "/app/test/main_test.gleam";

/// What the analysis of the packages a program can import leaves behind: the
/// standard library, and those a site added.
#[derive(Clone, Default)]
struct Loaded {
    packages: Vec<EcoString>,
    interfaces: imbl::HashMap<EcoString, ModuleInterface>,
    defined: imbl::HashMap<EcoString, DefinedModuleOrigin>,
}

// A panic is a WebAssembly trap: destructors do not run, so a `RefCell` borrowed
// at that moment stays borrowed. Nothing here is held across a call that can
// panic: what is loaded is a shared `Rc`.
thread_local! {
    static FILES: WasmFileSystem = WasmFileSystem::default();
    static LOADED: RefCell<Option<Rc<Loaded>>> = const { RefCell::new(None) };
}

/// Reports a panic in the compiler to the page's console.
#[wasm_bindgen]
pub fn initialise_panic_hook() {
    #[cfg(target_arch = "wasm32")]
    console_error_panic_hook::set_once();
}

fn loaded() -> Result<Rc<Loaded>, String> {
    LOADED
        .with(|s| s.borrow().clone())
        .ok_or("the standard library is not loaded".to_string())
}

fn files() -> WasmFileSystem {
    FILES.with(Clone::clone)
}

/// A package that depends on `dependencies`.
fn config(
    name: &str,
    target: Target,
    dependencies: &[EcoString],
) -> Result<PackageConfig, String> {
    let any = Requirement::hex(">= 0.0.0").map_err(|e| e.pretty_string())?;
    Ok(PackageConfig {
        name: name.into(),
        version: Version::new(1, 0, 0),
        target,
        dependencies: dependencies
            .iter()
            .map(|name| (name.clone(), any.clone()))
            .collect(),
        ..PackageConfig::default()
    })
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
    target_support: TargetSupport,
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
    compiler.target_support = target_support;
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

/// Gleam's version, as `gleam --version` says it.
#[wasm_bindgen]
pub fn version() -> String {
    gleam_core::version::COMPILER_VERSION.to_string()
}

/// The prelude's JavaScript: what `gleam.mjs` re-exports.
#[wasm_bindgen]
pub fn prelude() -> String {
    gleam_core::javascript::PRELUDE.to_string()
}

/// Analyses a package's sources, a JSON object of path (below `src/`, as
/// `gleam/list.gleam`) to text, against the packages of `loaded`, and adds what
/// programs need to be checked against it. With `codegen` its JavaScript is in
/// the answer.
fn load(
    config: &PackageConfig,
    sources: &str,
    codegen: bool,
    target_support: TargetSupport,
    mut loaded: Loaded,
) -> Result<Vec<Module>, String> {
    let sources: HashMap<String, String> =
        serde_json::from_str(sources).map_err(|e| e.to_string())?;
    let fs = files();
    fs.reset();
    for (path, text) in &sources {
        fs.write(&Utf8PathBuf::from(format!("/package/src/{path}")), text)
            .map_err(|e| e.pretty_string())?;
    }
    let out = format!("/build/{}", config.name);
    let warnings = VectorWarningEmitterIO::new();
    let compiled = compile_package(
        config,
        "/package",
        &out,
        Target::JavaScript,
        codegen,
        target_support,
        &mut loaded.interfaces,
        &mut loaded.defined,
        &warnings,
    )
    .into_result()
    .map_err(|e| e.pretty_string())?;

    let mut modules = vec![];
    for module in &compiled.modules {
        let interface = &module.ast.type_info;
        let functions: Vec<_> = interface
            .values
            .iter()
            .filter(|(_, value)| {
                value.publicity.is_importable()
                    && !matches!(value.variant, ValueConstructorVariant::Record { .. })
            })
            .collect();
        let mut erlang_only: Vec<String> = functions
            .iter()
            .filter(|(_, value)| {
                !value
                    .variant
                    .implementations()
                    .supports(Target::JavaScript)
            })
            .map(|(name, _)| name.to_string())
            .collect();
        erlang_only.sort();
        modules.push(Module {
            name: module.name.to_string(),
            internal: interface.is_internal,
            functions: functions.len(),
            erlang_only,
            javascript: if codegen {
                let path = format!("{out}/{}.mjs", module.name);
                Some(
                    fs.read(Utf8Path::new(&path))
                        .map_err(|e| e.pretty_string())?,
                )
            } else {
                None
            },
        });
    }
    fs.reset();
    loaded.packages.push(config.name.clone());
    LOADED.with(|s| *s.borrow_mut() = Some(Rc::new(loaded)));
    Ok(modules)
}

/// A module of a package that was loaded.
#[derive(Serialize)]
struct Module {
    name: String,
    /// It is meant for the package alone.
    internal: bool,
    /// How many functions and constants others can use,
    functions: usize,
    /// and which of them have no code for JavaScript.
    erlang_only: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    javascript: Option<String>,
}

fn answer(modules: &[Module]) -> Result<String, String> {
    serde_json::to_string(modules).map_err(|e| e.to_string())
}

/// What a library's `gleam.toml` says of it.
#[derive(Serialize)]
struct Described {
    name: String,
    version: String,
    licences: Vec<String>,
    /// The packages it needs, but the standard library,
    requirements: Vec<String>,
    /// and which standard library, if it is not `stdlib`, the version there is.
    #[serde(skip_serializing_if = "Option::is_none")]
    other_stdlib: Option<String>,
}

/// Reads a library's `gleam.toml`; answers a JSON `Described`.
#[wasm_bindgen]
pub fn describe(gleam_toml: &str, stdlib: &str) -> Result<String, String> {
    let config: PackageConfig = toml::from_str(gleam_toml).map_err(|e| e.to_string())?;
    let stdlib = Version::parse(stdlib).map_err(|e| e.to_string())?;
    let mut requirements: Vec<String> = config
        .dependencies
        .keys()
        .filter(|name| *name != STDLIB)
        .map(|name| name.to_string())
        .collect();
    requirements.sort();
    let described = Described {
        name: config.name.to_string(),
        version: config.version.to_string(),
        licences: config.licences.iter().map(|l| l.licence.clone()).collect(),
        requirements,
        other_stdlib: match config.dependencies.get(STDLIB) {
            Some(Requirement::Hex { version }) if !version.to_pubgrub().contains(&stdlib) => {
                Some(version.as_str().to_string())
            }
            _ => None,
        },
    };
    serde_json::to_string(&described).map_err(|e| e.to_string())
}

/// Analyses the standard library's `sources`, and forgets every other library.
/// Answers its modules, a JSON array of `Module`.
#[wasm_bindgen]
pub fn load_stdlib(sources: &str, codegen: bool) -> Result<String, String> {
    let config = config(STDLIB, Target::JavaScript, &[])?;
    let modules = load(
        &config,
        sources,
        codegen,
        TargetSupport::Enforced,
        Loaded::default(),
    )?;
    answer(&modules)
}

/// Analyses a library by its `gleam.toml` and its `sources`, after those it
/// depends on. A function of it may be Erlang's alone, as for `gleam build`:
/// the program that uses it is told. Answers as `load_stdlib` does.
#[wasm_bindgen]
pub fn load_library(gleam_toml: &str, sources: &str, codegen: bool) -> Result<String, String> {
    let config: PackageConfig = toml::from_str(gleam_toml).map_err(|e| e.to_string())?;
    config
        .check_gleam_compatibility()
        .map_err(|e| e.pretty_string())?;
    let modules = load(
        &config,
        sources,
        codegen,
        TargetSupport::NotEnforced,
        loaded()?.as_ref().clone(),
    )?;
    answer(&modules)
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
    /// Its place is in the page's tests.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    tests: bool,
}

#[derive(Serialize, Default)]
struct Analysis {
    /// No error: the program type-checks (for the target asked).
    ok: bool,
    diagnostics: Vec<Problem>,
    /// The generated code, when the target asked for it and there is no error.
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
    /// That of the page's tests.
    #[serde(skip_serializing_if = "Option::is_none")]
    tests: Option<String>,
}

/// One of the modules that are analysed, for the places in it.
struct Text<'a> {
    path: &'static str,
    source: &'a str,
    positions: Positions,
}

impl<'a> Text<'a> {
    fn new(path: &'static str, source: &'a str) -> Self {
        let positions = Positions::new(source);
        Text {
            path,
            source,
            positions,
        }
    }
}

/// `diagnostic` at its place in one of `texts`, or in the first where it is in none of them.
fn problem(diagnostic: &Diagnostic, texts: &[Text]) -> Problem {
    let found = diagnostic.location.as_ref().and_then(|location| {
        let text = texts.iter().find(|text| location.path == text.path)?;
        Some((text, &location.label))
    });
    let label = found.and_then(|(_, label)| label.text.clone());
    let Text {
        path,
        source,
        positions,
    } = found.map_or(&texts[0], |(text, _)| text);
    let mut message = diagnostic.title.clone();
    for part in [Some(&diagnostic.text), label.as_ref(), diagnostic.hint.as_ref()]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
    {
        message.push_str("\n\n");
        message.push_str(part.trim_end());
    }
    let (start, end) = match found {
        Some((_, label)) => (label.span.start as usize, label.span.end as usize),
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
        tests: *path == TESTS,
    }
}

/// Analyses `source`, the program (`main.gleam`), and generates its code for
/// `target`: `javascript` or `erlang`; and that of `tests`, a page's, which import
/// it. Answers a JSON `Analysis`.
#[wasm_bindgen]
pub fn analyse(source: &str, target: &str, tests: Option<String>) -> Result<String, String> {
    let target = match target {
        "javascript" => Target::JavaScript,
        "erlang" => Target::Erlang,
        other => return Err(format!("unknown target `{other}`")),
    };
    let loaded = loaded()?;
    let (mut interfaces, mut defined) = (loaded.interfaces.clone(), loaded.defined.clone());

    let fs = files();
    let mut texts = vec![Text::new(APP_SOURCE, source)];
    match &tests {
        Some(tests) => texts.push(Text::new(TESTS, tests)),
        None => fs
            .delete_directory(Utf8Path::new("/app/test"))
            .map_err(|e| e.pretty_string())?,
    }
    for text in &texts {
        fs.write(Utf8Path::new(text.path), text.source)
            .map_err(|e| e.pretty_string())?;
    }
    // Output of an earlier run must not be mistaken for this one's.
    let build = Utf8PathBuf::from("/build/main");
    if fs.is_directory(&build) {
        fs.delete_directory(&build).map_err(|e| e.pretty_string())?;
    }
    let config = config(APP, target, &loaded.packages)?;
    let warnings = VectorWarningEmitterIO::new();
    let outcome = compile_package(
        &config,
        "/app",
        "/build/main",
        target,
        true,
        TargetSupport::Enforced,
        &mut interfaces,
        &mut defined,
        &warnings,
    );

    let mut analysis = Analysis::default();
    let error = match outcome {
        Outcome::Ok(_) => None,
        Outcome::PartialFailure(_, error) | Outcome::TotalFailure(error) => Some(error),
    };
    if let Some(error) = &error {
        analysis.diagnostics.extend(
            error
                .to_diagnostics()
                .iter()
                .map(|d| problem(d, &texts)),
        );
    }
    analysis.diagnostics.extend(
        warnings
            .take()
            .iter()
            .map(|w| problem(&w.to_diagnostic(), &texts)),
    );
    analysis.ok = error.is_none();
    if analysis.ok {
        let code = |module: &str| {
            let path = match target {
                Target::JavaScript => format!("/build/main/{module}.mjs"),
                Target::Erlang => format!("/build/main/_gleam_artefacts/{module}.erl"),
            };
            fs.read(Utf8Path::new(&path)).ok()
        };
        analysis.code = code(APP);
        analysis.tests = tests.as_ref().and_then(|_| code("main_test"));
    }
    serde_json::to_string(&analysis).map_err(|e| e.to_string())
}
