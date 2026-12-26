//! rust-analyzer's analysis, for one Rust file in a browser worker.
//!
//! The crate graph is fixed: the document is the root of a crate named `main`,
//! which depends on `std`, `core` and `alloc`, built from the standard
//! library's own sources (the pinned toolchain's `rust-src`, packed by
//! `sysroot.ts`). Nothing reads a file system; the host hands in the sources.
//!
//! Every answer is a JSON string, with positions as LSP counts them: a line
//! and a column in UTF-16 code units.

use std::sync::Arc;

use triomphe::Arc as Shared;

use ra_ap_base_db::{
    CrateDisplayName, CrateGraphBuilder, CrateName, CrateOrigin, CrateWorkspaceData,
    DependencyBuilder, Env, FileSet, LangCrateOrigin, SourceRoot, TargetKind, VfsPath, Version,
    target::Arch, target::TargetData,
};
use ra_ap_cfg::CfgOptions;
use ra_ap_edition::Edition;
use ra_ap_ide::{
    AnalysisHost, AssistResolveStrategy, CallableSnippets, CompletionConfig,
    CompletionFieldsToResolve, DiagnosticsConfig, FileId, FilePosition, FileRange, HoverConfig,
    HoverDocFormat, LineCol, LineIndex, RaFixtureConfig, Severity, SubstTyLen, TextRange,
    TextSize,
};
use ra_ap_ide_db::{
    base_db::FileChange, imports::insert_use::{ImportGranularity, InsertUseConfig},
    ChangeWithProcMacros, SnippetCap,
};
use ra_ap_intern::Symbol;
use ra_ap_paths::{AbsPathBuf, Utf8PathBuf};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

/// What `rustc --print cfg` says for x86_64-unknown-linux-gnu, which the
/// analysis assumes. The same set is used for the standard library and for
/// the document.
const CFG: &[&str] = &[
    "debug_assertions",
    "panic=unwind",
    "target_abi=",
    "target_arch=x86_64",
    "target_endian=little",
    "target_env=gnu",
    "target_family=unix",
    "target_feature=fxsr",
    "target_feature=sse",
    "target_feature=sse2",
    "target_has_atomic=16",
    "target_has_atomic=32",
    "target_has_atomic=64",
    "target_has_atomic=8",
    "target_has_atomic=ptr",
    "target_has_atomic_primitive_alignment=16",
    "target_has_atomic_primitive_alignment=32",
    "target_has_atomic_primitive_alignment=64",
    "target_has_atomic_primitive_alignment=8",
    "target_has_atomic_primitive_alignment=ptr",
    "target_os=linux",
    "target_pointer_width=64",
    "target_vendor=unknown",
    "unix",
];

const DATA_LAYOUT: &str = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-i128:128-f80:128-n8:16:32:64-S128";

/// The standard library crates, with the crates each depends on.
const SYSROOT: &[(&str, &[&str])] = &[
    ("core", &[]),
    ("alloc", &["core"]),
    ("hashbrown", &["core", "alloc"]),
    ("panic_abort", &["core"]),
    ("unwind", &["core"]),
    ("panic_unwind", &["core", "alloc", "unwind"]),
    ("std_detect", &["core", "alloc"]),
    ("std", &["core", "alloc", "hashbrown", "panic_abort", "panic_unwind", "unwind", "std_detect"]),
];

/// The features the standard library builds hashbrown with.
const HASHBROWN_FEATURES: &[&str] = &["rustc-dep-of-std", "nightly", "rustc-internal-api"];

fn cfg_options() -> CfgOptions {
    let mut cfg = CfgOptions::default();
    for entry in CFG {
        match entry.split_once('=') {
            Some((key, value)) => {
                cfg.insert_key_value(Symbol::intern(key), Symbol::intern(value));
            }
            None => cfg.insert_atom(Symbol::intern(entry)),
        }
    }
    cfg
}

#[derive(Deserialize)]
struct SysrootFile(String, String, String);

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console)]
    fn error(message: &str);
}

/// Reports a panic on the console before the instance aborts.
fn report_panics() {
    std::panic::set_hook(Box::new(|info| error(&format!("rust-analysis panicked: {info}"))));
}

/// An error for JavaScript.
fn failure(message: impl Into<String>) -> JsError {
    JsError::new(&message.into())
}

#[derive(Serialize)]
struct Pos {
    line: u32,
    character: u32,
}

#[derive(Serialize)]
struct Range {
    start: Pos,
    end: Pos,
}

#[derive(Serialize)]
struct Diagnostic {
    range: Range,
    severity: u8,
    code: String,
    message: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    unnecessary: bool,
}

#[derive(Serialize)]
struct TextEdit {
    range: Range,
    #[serde(rename = "newText")]
    new_text: String,
}

#[derive(Serialize)]
struct Completion {
    label: String,
    kind: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    documentation: Option<String>,
    #[serde(rename = "filterText")]
    filter_text: String,
    #[serde(rename = "sortText")]
    sort_text: String,
    #[serde(rename = "textEdit")]
    text_edit: TextEdit,
    /// 2, LSP's snippet, if the text has places to go on at.
    #[serde(rename = "insertTextFormat", skip_serializing_if = "Option::is_none")]
    insert_text_format: Option<u8>,
    #[serde(rename = "additionalTextEdits", skip_serializing_if = "Vec::is_empty")]
    additional_text_edits: Vec<TextEdit>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    deprecated: bool,
}

#[derive(Serialize)]
struct Hover {
    markdown: String,
    range: Range,
}

#[derive(Serialize)]
struct Expansion {
    name: String,
    expansion: String,
}

/// The analysis of one document: rust-analyzer's database with the standard
/// library loaded, and the document as its only local file.
#[wasm_bindgen]
pub struct Session {
    host: AnalysisHost,
    main: FileId,
    text: String,
    index: Arc<LineIndex>,
}

#[wasm_bindgen]
impl Session {
    /// `sysroot` is a JSON array of `[crate, path in the crate, text]`.
    #[wasm_bindgen(constructor)]
    pub fn new(sysroot: &str) -> Result<Session, JsError> {
        report_panics();
        let files: Vec<SysrootFile> =
            serde_json::from_str(sysroot).map_err(|e| failure(format!("sysroot: {e}")))?;
        let mut change = FileChange::default();
        let mut graph = CrateGraphBuilder::default();
        let cwd = Shared::new(AbsPathBuf::assert(Utf8PathBuf::from("/")));
        let workspace = Shared::new(CrateWorkspaceData {
            target: Ok(TargetData { data_layout: DATA_LAYOUT.into(), arch: Arch::Other }),
            toolchain: Version::parse(env!("RUST_TOOLCHAIN")).ok(),
        });

        let main = FileId::from_raw(0);
        let mut next = 1;
        let mut library = FileSet::default();
        let mut roots_of = std::collections::HashMap::new();
        for SysrootFile(krate, path, text) in files {
            let id = FileId::from_raw(next);
            next += 1;
            let vfs_path = format!("/sysroot/library/{krate}/{path}");
            if path == "src/lib.rs" {
                roots_of.insert(krate.clone(), id);
            }
            library.insert(id, VfsPath::new_virtual_path(vfs_path));
            change.change_file(id, Some(text));
        }

        let mut crates = std::collections::HashMap::new();
        for (name, _) in SYSROOT {
            let Some(root) = roots_of.get(*name) else {
                return Err(failure(format!("sysroot has no crate {name}")));
            };
            let krate = graph.add_crate_root(
                *root,
                Edition::Edition2024,
                Some(CrateDisplayName::from_canonical_name(name)),
                None,
                {
                    let mut cfg = cfg_options();
                    if *name == "hashbrown" {
                        for f in HASHBROWN_FEATURES {
                            cfg.insert_key_value(Symbol::intern("feature"), Symbol::intern(f));
                        }
                    }
                    cfg
                },
                None,
                Env::default(),
                CrateOrigin::Lang(LangCrateOrigin::from(*name)),
                Vec::new(),
                TargetKind::Lib { is_proc_macro: false },
                cwd.clone(),
                workspace.clone(),
            );
            crates.insert(*name, krate);
        }
        for (name, deps) in SYSROOT {
            for dep in *deps {
                graph
                    .add_dep(
                        crates[name],
                        DependencyBuilder::with_prelude(
                            CrateName::new(dep).map_err(|e| failure(e.to_string()))?,
                            crates[dep],
                            true,
                            true,
                        ),
                    )
                    .map_err(|e| failure(format!("{e:?}")))?;
            }
        }

        let user = graph.add_crate_root(
            main,
            Edition::Edition2024,
            Some(CrateDisplayName::from_canonical_name("main")),
            None,
            cfg_options(),
            Some(cfg_options()),
            Env::default(),
            CrateOrigin::Local { repo: None, name: Some(Symbol::intern("main")) },
            Vec::new(),
            TargetKind::Bin,
            cwd,
            workspace,
        );
        // `std` and `core` are in the extern prelude; `alloc` needs `extern crate alloc;`.
        for (name, prelude) in [("std", true), ("core", true), ("alloc", false)] {
            graph
                .add_dep(
                    user,
                    DependencyBuilder::with_prelude(
                        CrateName::new(name).map_err(|e| failure(e.to_string()))?,
                        crates[name],
                        prelude,
                        true,
                    ),
                )
                .map_err(|e| failure(format!("{e:?}")))?;
        }

        let mut local = FileSet::default();
        local.insert(main, VfsPath::new_virtual_path("/main.rs".to_owned()));
        change.change_file(main, Some(String::new()));
        change.set_roots(vec![SourceRoot::new_local(local), SourceRoot::new_library(library)]);
        change.set_crate_graph(graph);

        let mut host = AnalysisHost::new(Some(128));
        apply(&mut host, change);
        Ok(Session { host, main, text: String::new(), index: Arc::new(LineIndex::new("")) })
    }

    /// Replaces the document's text.
    pub fn set_text(&mut self, text: &str) {
        let mut change = FileChange::default();
        change.change_file(self.main, Some(text.to_owned()));
        apply(&mut self.host, change);
        self.text = text.to_owned();
        self.index = Arc::new(LineIndex::new(text));
    }

    /// Syntax and semantic diagnostics, a JSON array in LSP's shape.
    pub fn diagnostics(&self) -> Result<String, JsError> {
        let analysis = self.host.analysis();
        let config = diagnostics_config();
        let found = analysis
            .full_diagnostics(&config, AssistResolveStrategy::None, self.main)
            .map_err(|_| failure("cancelled"))?;
        // rust-analyzer checks some expressions twice, such as the iterator of a `for`.
        let mut seen = std::collections::HashSet::new();
        let out: Vec<Diagnostic> = found
            .into_iter()
            .filter(|d| d.range.file_id == self.main)
            .filter(|d| seen.insert((d.range.range, d.code.as_str().to_owned(), d.message.clone())))
            .map(|d| Diagnostic {
                range: self.range(d.range.range),
                severity: match d.severity {
                    Severity::Error => 1,
                    Severity::Warning => 2,
                    Severity::WeakWarning => 4,
                    Severity::Allow => 4,
                },
                code: d.code.as_str().to_owned(),
                message: d.message,
                unnecessary: d.unused,
            })
            .collect();
        json(&out)
    }

    /// Hover: a JSON object with Markdown and a range, or an empty string.
    pub fn hover(&self, line: u32, character: u32) -> Result<String, JsError> {
        let Some(offset) = self.offset(line, character) else { return Ok(String::new()) };
        let analysis = self.host.analysis();
        let config = HoverConfig {
            links_in_hover: false,
            memory_layout: None,
            documentation: true,
            keywords: true,
            format: HoverDocFormat::Markdown,
            max_trait_assoc_items_count: Some(8),
            max_fields_count: Some(8),
            max_enum_variants_count: Some(8),
            max_subst_ty_len: SubstTyLen::LimitTo(32),
            show_drop_glue: false,
            ra_fixture: RaFixtureConfig::default(),
        };
        let range = FileRange { file_id: self.main, range: TextRange::empty(offset) };
        let result = analysis.hover(&config, range).map_err(|_| failure("cancelled"))?;
        match result {
            None => Ok(String::new()),
            Some(info) => json(&Hover {
                markdown: info.info.markup.as_str().to_owned(),
                range: self.range(info.range),
            }),
        }
    }

    /// Completions at a position, a JSON array in LSP's shape.
    pub fn completion(&self, line: u32, character: u32) -> Result<String, JsError> {
        let Some(offset) = self.offset(line, character) else { return Ok("[]".to_owned()) };
        let analysis = self.host.analysis();
        let config = completion_config();
        let position = FilePosition { file_id: self.main, offset };
        let items = analysis
            .completions(&config, position, None)
            .map_err(|_| failure("cancelled"))?
            .unwrap_or_default();
        let out: Vec<Completion> = items
            .into_iter()
            .enumerate()
            .map(|(i, item)| {
                let mut main_edit = None;
                let mut additional = Vec::new();
                for indel in item.text_edit.iter() {
                    let edit = TextEdit {
                        range: self.range(indel.delete),
                        new_text: indel.insert.clone(),
                    };
                    if main_edit.is_none() && indel.delete.contains_inclusive(offset) {
                        main_edit = Some(edit);
                    } else {
                        additional.push(edit);
                    }
                }
                let text_edit = main_edit.unwrap_or_else(|| TextEdit {
                    range: self.range(item.source_range),
                    new_text: item.lookup().to_owned(),
                });
                Completion {
                    label: item.label.primary.to_string(),
                    kind: completion_kind(&item.kind),
                    detail: item.detail.clone().or_else(|| item.label.detail_left.as_ref().map(|d| d.to_string())),
                    documentation: item.documentation.as_ref().map(|d| d.as_str().to_owned()),
                    filter_text: item.lookup().to_owned(),
                    // The most relevant first: a name in scope before one that needs an import.
                    sort_text: format!("{:08x}{i:05}", !item.relevance.score()),
                    text_edit,
                    insert_text_format: item.is_snippet.then_some(2),
                    additional_text_edits: additional,
                    deprecated: item.deprecated,
                }
            })
            .collect();
        json(&out)
    }

    /// The macro call at a position, expanded recursively: a JSON object
    /// with the macro's name and the expansion, or an empty string.
    pub fn expand(&self, line: u32, character: u32) -> Result<String, JsError> {
        let Some(offset) = self.offset(line, character) else { return Ok(String::new()) };
        let analysis = self.host.analysis();
        let position = FilePosition { file_id: self.main, offset };
        match analysis.expand_macro(position).map_err(|_| failure("cancelled"))? {
            None => Ok(String::new()),
            Some(m) => json(&Expansion { name: m.name, expansion: m.expansion }),
        }
    }
}

impl Session {
    fn offset(&self, line: u32, character: u32) -> Option<TextSize> {
        // The column arrives in UTF-16 code units; the line index counts UTF-8 bytes.
        let start = self.index.line(line)?;
        let line_text = &self.text[usize::from(start.start())..usize::from(start.end())];
        let mut units = 0u32;
        let mut bytes = 0usize;
        for c in line_text.chars() {
            if units >= character || c == '\n' || c == '\r' {
                break;
            }
            units += c.len_utf16() as u32;
            bytes += c.len_utf8();
        }
        let col = LineCol { line, col: bytes as u32 };
        self.index.offset(col)
    }

    fn position(&self, offset: TextSize) -> Pos {
        let LineCol { line, col } = self.index.line_col(offset);
        let start = self.index.line(line).map(|r| usize::from(r.start())).unwrap_or(0);
        let upto = &self.text[start..(start + col as usize).min(self.text.len())];
        Pos { line, character: upto.encode_utf16().count() as u32 }
    }

    fn range(&self, range: TextRange) -> Range {
        Range { start: self.position(range.start()), end: self.position(range.end()) }
    }
}

/// `AnalysisHost::apply_change` times itself with `Instant`, which
/// `wasm32-unknown-unknown` cannot do; this is what it does besides.
fn apply(host: &mut AnalysisHost, change: FileChange) {
    ChangeWithProcMacros { source_change: change, proc_macros: None }
        .apply(host.raw_database_mut());
}

fn json<T: Serialize>(value: &T) -> Result<String, JsError> {
    serde_json::to_string(value).map_err(|e| failure(e.to_string()))
}

fn diagnostics_config() -> DiagnosticsConfig {
    DiagnosticsConfig {
        enabled: true,
        // The analysis has no server for proc macros: without these, each use of one is an error.
        proc_macros_enabled: false,
        proc_attr_macros_enabled: false,
        // "Experimental" are, among others, names, fields and methods that do not exist, and
        // traits that a type lacks: most of what a reader gets wrong.
        disable_experimental: false,
        disabled: Default::default(),
        style_lints: true,
        // What follows is for the fixes of a diagnostic, which nothing here asks for.
        expr_fill_default: Default::default(),
        snippet_cap: None,
        insert_use: insert_use(),
        prefer_no_std: false,
        prefer_prelude: true,
        prefer_absolute: false,
        term_search_fuel: 0,
        show_rename_conflicts: false,
    }
}

fn insert_use() -> InsertUseConfig {
    InsertUseConfig {
        granularity: ImportGranularity::Crate,
        enforce_granularity: true,
        prefix_kind: ra_ap_hir::PrefixKind::Plain,
        group: true,
        skip_glob_imports: true,
    }
}

fn completion_config() -> CompletionConfig<'static> {
    CompletionConfig {
        enable_postfix_completions: true,
        enable_imports_on_the_fly: true,
        enable_self_on_the_fly: true,
        enable_auto_iter: true,
        enable_auto_await: true,
        enable_auto_dyn: true,
        enable_private_editable: false,
        enable_term_search: false,
        enable_turbofish: true,
        term_search_fuel: 200,
        full_function_signatures: false,
        callable: Some(CallableSnippets::FillArguments),
        add_colons_to_module: false,
        add_semicolon_to_unit: false,
        snippet_cap: SnippetCap::new(true),
        insert_use: insert_use(),
        prefer_no_std: false,
        prefer_prelude: true,
        prefer_absolute: false,
        snippets: Vec::new(),
        limit: Some(200),
        fields_to_resolve: CompletionFieldsToResolve::empty(),
        exclude_flyimport: Vec::new(),
        exclude_traits: &[],
        ra_fixture: RaFixtureConfig::default(),
    }
}

/// LSP's CompletionItemKind.
fn completion_kind(kind: &ra_ap_ide::CompletionItemKind) -> u8 {
    use ra_ap_ide::{CompletionItemKind as K, SymbolKind as S};
    match kind {
        K::SymbolKind(s) => match s {
            S::Function | S::Method | S::SelfParam => 3,
            S::Struct | S::Union => 22,
            S::Enum => 13,
            S::Trait => 8,
            S::TypeAlias | S::TypeParam | S::SelfType => 7,
            S::Module | S::CrateRoot => 9,
            S::Field => 5,
            S::Variant => 20,
            S::Const | S::ConstParam => 21,
            S::Static | S::Local | S::ValueParam => 6,
            S::Macro | S::ProcMacro | S::Attribute | S::Derive | S::DeriveHelper => 3,
            _ => 1,
        },
        K::Binding => 6,
        K::BuiltinType => 7,
        K::InferredType => 7,
        K::Keyword => 14,
        K::Snippet => 15,
        K::UnresolvedReference => 1,
        K::Expression => 1,
    }
}
