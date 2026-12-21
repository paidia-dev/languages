//! The binary as a listing: each part's offset, its bytes in hexadecimal, and
//! what they say. An instruction and a module's field are worded by
//! `wasmprinter`, in the text format; what has no text of its own (a header, a
//! count, a size) is worded as a comment.

use crate::{
    places::Places,
    text::{Position, Range, Text},
};
use serde::Serialize;
use std::{collections::HashMap, fmt::Write};
use wasmparser::{BinaryReader, KnownCustom, Parser, Payload};

#[derive(Serialize)]
pub struct Mapping {
    /// The lines of the listing.
    from: Range,
    /// The text they came from.
    to: Range,
}

#[derive(Serialize)]
pub struct Listing {
    pub text: String,
    mappings: Vec<Mapping>,
}

/// The bytes on one line.
const ROW: usize = 8;

/// The parts of the binary: where each begins and what it says.
struct Parts {
    parts: Vec<(u64, String)>,
    /// What `wasmprinter` writes for what begins at an offset.
    printed: HashMap<u64, String>,
}

impl Parts {
    fn note(&mut self, offset: u64, note: impl std::fmt::Display) {
        self.parts.push((offset, format!(";; {note}")));
    }

    fn printed(&mut self, offset: u64, otherwise: impl FnOnce() -> String) {
        let said = self.printed.get(&offset).cloned();
        self.parts.push((offset, said.unwrap_or_else(otherwise)));
    }

    /// A section of `count` items: its header, its count, and each item.
    fn section(&mut self, previous: u64, name: &str, contents: std::ops::Range<u64>) {
        self.note(
            previous,
            format_args!("{name} section, {}", bytes(contents.end - contents.start)),
        );
    }
}

fn bytes(count: u64) -> String {
    match count {
        1 => "1 byte".to_string(),
        n => format!("{n} bytes"),
    }
}

fn counted(count: u32, one: &str, many: &str) -> String {
    match count {
        1 => format!("1 {one}"),
        n => format!("{n} {many}"),
    }
}

fn printed(binary: &[u8]) -> HashMap<u64, String> {
    let mut storage = String::new();
    let mut found = HashMap::new();
    if let Ok(lines) = wasmprinter::Config::new().offsets_and_lines(binary, &mut storage) {
        for (offset, line) in lines {
            let line = line.trim();
            if let Some(offset) = offset
                && !line.is_empty()
            {
                found.entry(offset).or_insert_with(|| line.to_string());
            }
        }
    }
    found
}

/// The subsections of the `name` section by their numbers: the names of what.
const NAMES: [&str; 12] = [
    "module",
    "function",
    "local",
    "label",
    "type",
    "table",
    "memory",
    "global",
    "element segment",
    "data segment",
    "field",
    "tag",
];

/// Each subsection of the `name` section: a number, a size and its contents.
fn names(parts: &mut Parts, mut reader: BinaryReader) -> wasmparser::Result<()> {
    while !reader.eof() {
        let at = reader.original_position();
        let what = NAMES.get(reader.read_u8()? as usize).unwrap_or(&"other");
        parts.note(at, format_args!("{what} names"));
        let size = reader.read_var_u32()?;
        reader.read_bytes(size as usize)?;
    }
    Ok(())
}

fn parts(binary: &[u8], places: &Places) -> wasmparser::Result<Vec<(u64, String)>> {
    let mut parts = Parts {
        parts: Vec::new(),
        printed: printed(binary),
    };
    // The offset where the part before ended: a section's header begins there.
    let mut previous = 8;
    let imported = Parser::new(0)
        .parse_all(binary)
        .filter_map(|p| match p {
            Ok(Payload::ImportSection(r)) => Some(
                r.into_imports()
                    .filter(|i| matches!(i, Ok(i) if matches!(i.ty, wasmparser::TypeRef::Func(_) | wasmparser::TypeRef::FuncExact(_))))
                    .count(),
            ),
            _ => None,
        })
        .sum::<usize>();
    let name = |index: usize| match places.functions.get(index) {
        Some((Some(name), _)) => format!("function {name}"),
        _ => format!("function {index}"),
    };
    let mut body = imported;
    for payload in Parser::new(0).parse_all(binary) {
        macro_rules! section {
            ($reader:expr, $name:expr, $one:expr, $many:expr) => {{
                let reader = $reader;
                let range = reader.range();
                parts.section(previous, $name, range.clone());
                parts.note(range.start, counted(reader.count(), $one, $many));
                for item in reader.into_iter_with_offsets() {
                    parts.printed(item?.0, || format!(";; {}", $one));
                }
                previous = range.end;
            }};
        }
        match payload? {
            Payload::Version { num, .. } => {
                parts.note(0, "\"\\0asm\", the magic number");
                parts.note(4, format_args!("version {num}"));
            }
            Payload::TypeSection(r) => section!(r, "type", "type", "types"),
            Payload::ImportSection(r) => section!(r, "import", "import", "imports"),
            Payload::FunctionSection(r) => {
                let range = r.range();
                parts.section(previous, "function", range.clone());
                parts.note(range.start, counted(r.count(), "function", "functions"));
                for (i, item) in r.into_iter_with_offsets().enumerate() {
                    let (offset, ty) = item?;
                    parts.note(offset, format_args!("{} has type {ty}", name(imported + i)));
                }
                previous = range.end;
            }
            Payload::TableSection(r) => section!(r, "table", "table", "tables"),
            Payload::MemorySection(r) => section!(r, "memory", "memory", "memories"),
            Payload::TagSection(r) => section!(r, "tag", "tag", "tags"),
            Payload::GlobalSection(r) => section!(r, "global", "global", "globals"),
            Payload::ExportSection(r) => section!(r, "export", "export", "exports"),
            Payload::StartSection { func, range } => {
                parts.section(previous, "start", range.clone());
                let start = name(func as usize);
                parts.note(range.start, format_args!("starts with {start}"));
                previous = range.end;
            }
            Payload::ElementSection(r) => {
                section!(r, "element", "element segment", "element segments")
            }
            Payload::DataCountSection { count, range } => {
                parts.section(previous, "data count", range.clone());
                parts.note(range.start, counted(count, "data segment", "data segments"));
                previous = range.end;
            }
            Payload::DataSection(r) => section!(r, "data", "data segment", "data segments"),
            Payload::CodeSectionStart {
                count,
                unchecked_range: range,
                ..
            } => {
                parts.section(previous, "code", range.clone());
                parts.note(range.start, counted(count, "body", "bodies"));
                // The bodies follow the count, a LEB128 number.
                previous = range.start + leb_length(binary, range.start);
            }
            Payload::CodeSectionEntry(entry) => {
                let range = entry.range();
                parts.note(
                    previous,
                    format_args!("{}, {}", name(body), bytes(range.end - range.start)),
                );
                let locals = entry.get_locals_reader()?;
                let mut kinds = Vec::new();
                for local in locals {
                    let (count, ty) = local?;
                    kinds.push(format!("{count} {ty}"));
                }
                let said = match kinds.is_empty() {
                    true => "no locals".to_string(),
                    false => format!("locals: {}", kinds.join(", ")),
                };
                parts.note(range.start, said);
                for item in entry.get_operators_reader()?.into_iter_with_offsets() {
                    let (operator, offset) = item?;
                    // The text format closes a function with a parenthesis.
                    if offset + 1 == range.end {
                        parts.parts.push((offset, "end".to_string()));
                    } else {
                        parts.printed(offset, || format!(";; {operator:?}"));
                    }
                }
                body += 1;
                previous = range.end;
            }
            Payload::CustomSection(custom) => {
                let range = custom.range();
                parts.section(previous, "custom", range.clone());
                parts.note(range.start, format_args!("\"{}\"", custom.name()));
                if let KnownCustom::Name(_) = custom.as_known() {
                    names(&mut parts, custom.data_reader())?;
                } else if !custom.data().is_empty() {
                    parts.note(custom.data_offset(), "contents");
                }
                previous = range.end;
            }
            _ => {}
        }
    }
    parts.parts.sort_by_key(|(offset, _)| *offset);
    Ok(parts.parts)
}

fn leb_length(binary: &[u8], at: u64) -> u64 {
    let rest = &binary[at as usize..];
    1 + rest.iter().take_while(|byte| **byte & 0x80 != 0).count() as u64
}

pub fn list(binary: &[u8], places: &Places, text: &Text) -> wasmparser::Result<Listing> {
    let parts = parts(binary, places)?;
    let mut listing = Listing {
        text: String::new(),
        mappings: Vec::new(),
    };
    let mut line = 0;
    for (i, (offset, said)) in parts.iter().enumerate() {
        let end = parts.get(i + 1).map_or(binary.len() as u64, |next| next.0);
        let part = &binary[*offset as usize..end as usize];
        let first = line;
        let mut width = 0;
        for (row, chunk) in part.chunks(ROW).enumerate() {
            let hex: Vec<_> = chunk.iter().map(|byte| format!("{byte:02x}")).collect();
            let mut written = format!("{:06x}  {}", *offset as usize + row * ROW, hex.join(" "));
            if row == 0 {
                let _ = write!(written, "{:1$}  {said}", "", 3 * ROW - 1 - hex.join(" ").len());
            }
            width = written.encode_utf16().count();
            listing.text.push_str(&written);
            listing.text.push('\n');
            line += 1;
        }
        if let Some(stretch) = places.exactly(*offset)
            && line > first
        {
            let from = Range {
                start: Position {
                    line: first,
                    character: 0,
                },
                end: Position {
                    line: line - 1,
                    character: width as u32,
                },
            };
            listing.mappings.push(Mapping {
                from,
                to: text.range(stretch),
            });
        }
    }
    listing.text.pop();
    Ok(listing)
}
