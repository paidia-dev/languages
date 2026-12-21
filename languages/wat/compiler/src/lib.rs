//! The Bytecode Alliance's wasm-tools for the browser, behind a small JSON
//! interface (languages/wat): `wast` parses the text format and writes the
//! binary, `wasmparser` validates it, `wasmprinter` words the listing.
//!
//! wasm-tools reports a parse error at its place in the text, but a validation
//! error at its offset in the binary. `places.rs` keeps which text each part of
//! the binary came from, so that both kinds of error, a trap's offset in a
//! stack trace and the lines of the listing point at the document.

mod listing;
mod places;
mod text;

use places::Places;
use serde::Serialize;
use std::cell::RefCell;
use text::{Range, Text};
use wasm_bindgen::prelude::*;
use wasmparser::{
    ExternalKind, FuncType, Parser, Payload, TypeRef, ValidPayload, Validator, WasmFeatures,
    types::Types,
};
use wast::{
    Wat,
    core::EncodeOptions,
    parser::{self, ParseBuffer},
};

#[derive(Serialize, Debug)]
struct Diagnostic {
    range: Range,
    message: String,
}

#[derive(Serialize)]
struct Signature {
    params: Vec<String>,
    results: Vec<String>,
}

#[derive(Serialize)]
struct Import {
    module: String,
    name: String,
    /// `func`, `table`, `memory`, `global` or `tag`.
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    signature: Option<Signature>,
    range: Range,
}

#[derive(Serialize)]
struct Export {
    name: String,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    signature: Option<Signature>,
    /// A global's type, such as `i32` or `(mut i64)`'s `i64`.
    #[serde(skip_serializing_if = "Option::is_none")]
    global: Option<String>,
}

/// A function, by its index in the module: what a stack trace names.
#[derive(Serialize)]
struct Function {
    /// Its name in the text, `$` included; without one, the first it is exported by.
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    range: Range,
}

#[derive(Serialize, Default)]
struct Module {
    imports: Vec<Import>,
    exports: Vec<Export>,
    functions: Vec<Function>,
    /// The offset of each instruction in the binary, and its text, in order.
    code: Vec<(u64, Range)>,
}

#[derive(Serialize, Default)]
struct Analysis {
    diagnostics: Vec<Diagnostic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    module: Option<Module>,
}

/// The standard's newest edition, WebAssembly 3.0. wasm-tools counts threads
/// among its features; the published standard does not, and a page has no
/// shared memory to give.
fn features() -> WasmFeatures {
    WasmFeatures::WASM3.difference(WasmFeatures::THREADS)
}

struct Compiled {
    bytes: Vec<u8>,
    places: Places,
    types: Types,
}

/// Parses, encodes and validates `source`, or says what is wrong with it: the
/// first error of the text, or every function's first error of validation.
fn compile(source: &str, text: &Text) -> Result<Compiled, Vec<Diagnostic>> {
    let at = |error: &wast::Error| {
        vec![Diagnostic {
            range: text.range(text.token(error.span().offset())),
            message: match error.message() {
                m if m.starts_with("support for parsing components") => {
                    "a component: this playground takes a core module".to_string()
                }
                m => m,
            },
        }]
    };
    let mut buffer = ParseBuffer::new(source).map_err(|e| at(&e))?;
    buffer.track_instr_spans(true);
    let mut wat = parser::parse::<Wat>(&buffer).map_err(|e| at(&e))?;
    let bytes = EncodeOptions::new()
        .encode_wat(&mut wat)
        .map_err(|e| at(&e))?;
    let places = Places::new(&wat, &bytes, text);

    let mut diagnostics = Vec::new();
    let mut failed = |error: wasmparser::BinaryReaderError| {
        diagnostics.push(Diagnostic {
            range: text.range(text.first_line(places.at(error.offset()))),
            message: error.message().to_string(),
        });
    };
    let mut validator = Validator::new_with_features(features());
    let mut allocations = Default::default();
    let mut types = None;
    for payload in Parser::new(0).parse_all(&bytes) {
        let checked = payload.and_then(|p| validator.payload(&p));
        match checked {
            Ok(ValidPayload::Func(function, body)) => {
                let mut function = function.into_validator(allocations);
                if let Err(error) = function.validate(&body) {
                    failed(error);
                }
                allocations = function.into_allocations();
            }
            Ok(ValidPayload::End(end)) => types = Some(end),
            Ok(_) => {}
            Err(error) => {
                failed(error);
                break;
            }
        }
    }
    match types {
        Some(types) if diagnostics.is_empty() => Ok(Compiled {
            bytes,
            places,
            types,
        }),
        _ => Err(diagnostics),
    }
}

fn signature(ty: &FuncType) -> Signature {
    let names = |types: &[wasmparser::ValType]| types.iter().map(ToString::to_string).collect();
    Signature {
        params: names(ty.params()),
        results: names(ty.results()),
    }
}

fn describe(compiled: &Compiled, text: &Text) -> Result<Module, wasmparser::BinaryReaderError> {
    let types = compiled.types.as_ref();
    let function = |index: u32| signature(types[types.core_function_at(index)].unwrap_func());
    let mut module = Module {
        functions: compiled
            .places
            .functions
            .iter()
            .map(|(name, stretch)| Function {
                name: name.clone(),
                range: text.range(*stretch),
            })
            .collect(),
        code: compiled
            .places
            .code
            .iter()
            .map(|(offset, stretch)| (*offset, text.range(*stretch)))
            .collect(),
        ..Module::default()
    };
    for payload in Parser::new(0).parse_all(&compiled.bytes) {
        match payload? {
            Payload::ImportSection(reader) => {
                for item in reader.into_imports_with_offsets() {
                    let (offset, import) = item?;
                    let (kind, signature) = match import.ty {
                        TypeRef::Func(ty) | TypeRef::FuncExact(ty) => (
                            "func",
                            Some(signature(
                                types[types.core_type_at_in_module(ty)].unwrap_func(),
                            )),
                        ),
                        TypeRef::Table(_) => ("table", None),
                        TypeRef::Memory(_) => ("memory", None),
                        TypeRef::Global(_) => ("global", None),
                        TypeRef::Tag(_) => ("tag", None),
                    };
                    module.imports.push(Import {
                        module: import.module.to_string(),
                        name: import.name.to_string(),
                        kind,
                        signature,
                        range: text.range(compiled.places.at(offset)),
                    });
                }
            }
            Payload::ExportSection(reader) => {
                for export in reader {
                    let export = export?;
                    let (kind, signature, global) = match export.kind {
                        ExternalKind::Func | ExternalKind::FuncExact => {
                            if let Some(exported) = module.functions.get_mut(export.index as usize)
                            {
                                exported.name.get_or_insert_with(|| export.name.to_string());
                            }
                            ("func", Some(function(export.index)), None)
                        }
                        ExternalKind::Table => ("table", None, None),
                        ExternalKind::Memory => ("memory", None, None),
                        ExternalKind::Global => (
                            "global",
                            None,
                            Some(types.global_at(export.index).content_type.to_string()),
                        ),
                        ExternalKind::Tag => ("tag", None, None),
                    };
                    module.exports.push(Export {
                        name: export.name.to_string(),
                        kind,
                        signature,
                        global,
                    });
                }
            }
            _ => {}
        }
    }
    Ok(module)
}

/// Reports a panic to the page's console.
#[wasm_bindgen]
pub fn initialise_panic_hook() {
    #[cfg(target_arch = "wasm32")]
    console_error_panic_hook::set_once();
}

thread_local! {
    static BINARY: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).expect("plain data")
}

/// What is wrong with `source`: `{ diagnostics }`; or nothing, and what the
/// module holds: `{ diagnostics: [], module }`, its binary kept for `binary`.
#[wasm_bindgen]
pub fn analyse(source: &str) -> String {
    let text = Text::new(source);
    let analysis = match compile(source, &text) {
        Err(diagnostics) => Analysis {
            diagnostics,
            module: None,
        },
        Ok(compiled) => {
            let module = describe(&compiled, &text).expect("a valid module");
            BINARY.with(|b| *b.borrow_mut() = compiled.bytes);
            Analysis {
                diagnostics: Vec::new(),
                module: Some(module),
            }
        }
    };
    json(&analysis)
}

/// The binary of the last document `analyse` found valid.
#[wasm_bindgen]
pub fn binary() -> Vec<u8> {
    BINARY.with(|b| std::mem::take(&mut *b.borrow_mut()))
}

/// The binary of `source`, listed: `{ diagnostics, listing: { text, mappings } }`.
#[wasm_bindgen]
pub fn list(source: &str) -> String {
    #[derive(Serialize)]
    struct Listed {
        diagnostics: Vec<Diagnostic>,
        #[serde(skip_serializing_if = "Option::is_none")]
        listing: Option<listing::Listing>,
    }
    let text = Text::new(source);
    json(&match compile(source, &text) {
        Err(diagnostics) => Listed {
            diagnostics,
            listing: None,
        },
        Ok(compiled) => Listed {
            diagnostics: Vec::new(),
            listing: Some(
                listing::list(&compiled.bytes, &compiled.places, &text).expect("a valid module"),
            ),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn problems(source: &str) -> Vec<(u32, u32, u32, String)> {
        match compile(source, &Text::new(source)) {
            Ok(_) => Vec::new(),
            Err(d) => d
                .into_iter()
                .map(|d| {
                    (
                        d.range.start.line,
                        d.range.start.character,
                        d.range.end.character,
                        d.message,
                    )
                })
                .collect(),
        }
    }

    /// The one problem of `source`: the text it marks, and its message.
    fn problem(source: &str) -> (String, String) {
        let found = problems(source);
        let [(line, start, end, message)] = &found[..] else {
            panic!("{source}: {found:?}");
        };
        let line = source.lines().nth(*line as usize).unwrap_or("");
        let marked = line[*start as usize..*end as usize].to_string();
        (marked, message.clone())
    }

    #[test]
    fn an_error_marks_its_text() {
        for (source, marked, message) in [
            ("(module (func i32.cons 1))", "i32.cons", "unknown operator"),
            ("(func (local.get $x))", "$x", "failed to find name `$x`"),
            (
                "(func (result i32)\n  (i32.add (i32.const 1) (i64.const 2)))",
                "i32.add",
                "expected i32, found i64",
            ),
            ("(func (call 7))", "call 7", "unknown function 7"),
            (
                "(func (result i32)\n  (nop))",
                ")",
                "expected i32 but nothing on stack",
            ),
            (
                "(global i32 (i64.const 1))",
                "(global i32 (i64.const 1))",
                "expected i32, found i64",
            ),
            (
                "(func (export \"a\"))\n(func (export \"a\")\n  (nop))",
                "(func (export \"a\")",
                "duplicate export name `a`",
            ),
            ("(module", "e", "expected `)`"),
            ("(component)", "component", "core module"),
            ("(func i32.atomic.load)", "i32.atomic.load", "threads"),
        ] {
            let (found, said) = problem(source);
            assert_eq!(found, marked, "{source}");
            assert!(said.contains(message), "{source}: {said}");
        }
        assert_eq!(problems("").len(), 1);
    }

    #[test]
    fn every_function_reports_its_own_error() {
        let found = problems("(func (result i32))\n(func (nop))\n(func i32.const 1)");
        let lines: Vec<_> = found.iter().map(|p| p.0).collect();
        assert_eq!(lines, [0, 2]);
    }

    #[test]
    fn webassembly_3_is_valid() {
        let source = r#"
            (type $point (struct (field $x i32) (field $y (mut i32))))
            (tag $oops (param i32))
            (memory i64 1) (memory $second 1)
            (func (param (ref $point)) (result i32)
              (block $caught (result i32)
                (try_table (catch $oops $caught) (throw $oops (struct.get $point $x (local.get 0))))
                (unreachable)))
            (func $loop (return_call $loop))
            (func (result v128)
              (i32x4.relaxed_trunc_f32x4_s (v128.const f32x4 1 2 3 4)))"#;
        assert_eq!(problems(source), []);
    }

    const PROGRAM: &str = r#"(module
  (import "console" "log" (func $log (param i32)))
  (memory (export "memory") 1)
  (data (i32.const 8) "Hello, world!")
  (func $pick (export "pick") (param $a i32) (result i32) (local i64 i64)
    (if (result i32) (local.get $a)
      (then i32.const 1)
      (else (i32.add (local.get 0) (i32.const 1000)))))
  (func (call $log (call $pick (i32.const 5)))))"#;

    #[test]
    fn the_listing_says_every_byte_and_where_it_came_from() {
        let text = Text::new(PROGRAM);
        let Ok(compiled) = compile(PROGRAM, &text) else {
            panic!("{:?}", problems(PROGRAM));
        };
        let listing = listing::list(&compiled.bytes, &compiled.places, &text).unwrap();
        let mut bytes = Vec::new();
        for line in listing.text.lines() {
            let hex = line[8..].get(..23).unwrap_or(&line[8..]);
            bytes.extend(
                hex.split_whitespace()
                    .map(|byte| u8::from_str_radix(byte, 16).unwrap()),
            );
        }
        assert_eq!(bytes, compiled.bytes);
        for line in [
            "000000  00 61 73 6d              ;; \"\\0asm\", the magic number",
            "i32.const 1000",
            "(data (;0;) (i32.const 8) \"Hello, world!\")",
            ";; function $pick, 18 bytes",
            ";; function 2, 8 bytes",
            ";; locals: 2 i64",
            ";; local names",
        ] {
            assert!(listing.text.contains(line), "{line}\n{}", listing.text);
        }
        assert!(listing.text.contains("0b                       end\n"));
    }

    #[test]
    fn a_module_says_what_it_imports_and_exports_and_where_its_code_is() {
        let analysis: serde_json::Value = serde_json::from_str(&analyse(PROGRAM)).unwrap();
        let module = &analysis["module"];
        assert_eq!(module["imports"][0]["signature"]["params"][0], "i32");
        assert_eq!(module["exports"][1]["name"], "pick");
        let names: Vec<_> = (0..3)
            .map(|i| module["functions"][i]["name"].as_str())
            .collect();
        assert_eq!(names, [Some("$log"), Some("$pick"), None]);
        assert_eq!(module["code"][0][1]["start"]["line"], 5);
        assert_eq!(&binary()[..4], b"\0asm");
    }
}
