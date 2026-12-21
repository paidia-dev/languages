//! Which text each part of the binary came from.
//!
//! `wast` writes a module's sections in the order of the standard, each
//! section's items in the order of the fields it was given, and each function's
//! instructions in theirs. So the n-th item of a section is the n-th field of
//! that kind, and the n-th operator of a body the n-th instruction, whose
//! offset in the text the parser recorded.

use crate::text::{Stretch, Text};
use wasmparser::{Parser, Payload};
use wast::{
    Wat,
    core::{FuncKind, ItemKind, ModuleField, ModuleKind},
    token::Index,
};

#[derive(Default)]
pub struct Places {
    /// The parts of the binary that have a text, by the offset each begins at,
    /// in order; a part reaches to the next.
    parts: Vec<(u64, Stretch)>,
    /// The instructions among them.
    pub code: Vec<(u64, Stretch)>,
    /// Every function, the imported ones first: its name in the text and its field.
    pub functions: Vec<(Option<String>, Stretch)>,
}

impl Places {
    pub fn new(wat: &Wat, bytes: &[u8], text: &Text) -> Self {
        let mut places = Places::default();
        if let Wat::Module(module) = wat
            && let ModuleKind::Text(fields) = &module.kind
        {
            places.functions = functions(fields, text);
            // The bytes come from `wast` itself: they parse.
            let _ = places.walk(fields, bytes, text);
        }
        places.parts.sort_by_key(|(offset, _)| *offset);
        places
    }

    /// The text of what is at `offset` in the binary.
    pub fn at(&self, offset: u64) -> Stretch {
        let next = self.parts.partition_point(|(start, _)| *start <= offset);
        match self.parts.get(next.saturating_sub(1)) {
            Some((_, stretch)) => *stretch,
            None => Stretch { start: 0, end: 0 },
        }
    }

    /// The text of the part that begins at `offset`, if one does.
    pub fn exactly(&self, offset: u64) -> Option<Stretch> {
        let found = self.parts.binary_search_by_key(&offset, |(start, _)| *start);
        found.ok().map(|i| self.parts[i].1)
    }

    fn items(&mut self, offsets: Vec<u64>, spans: &[usize], text: &Text) {
        for (offset, span) in offsets.into_iter().zip(spans) {
            self.parts.push((offset, text.field(*span)));
        }
    }

    fn walk(
        &mut self,
        fields: &[ModuleField],
        bytes: &[u8],
        text: &Text,
    ) -> wasmparser::Result<()> {
        let of = |f: &dyn Fn(&ModuleField) -> Option<usize>| -> Vec<usize> {
            fields.iter().filter_map(f).collect()
        };
        let functions: Vec<_> = fields
            .iter()
            .filter_map(|field| match field {
                ModuleField::Func(f) => Some(f),
                _ => None,
            })
            .collect();
        let function_spans: Vec<_> = functions.iter().map(|f| f.span.offset()).collect();
        let mut bodies = functions.iter();
        for payload in Parser::new(0).parse_all(bytes) {
            macro_rules! section {
                ($reader:expr, $spans:expr) => {{
                    let offsets = $reader
                        .into_iter_with_offsets()
                        .map(|item| item.map(|(offset, _)| offset))
                        .collect::<wasmparser::Result<Vec<_>>>()?;
                    self.items(offsets, &$spans, text);
                }};
            }
            match payload? {
                Payload::TypeSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Type(t) => Some(t.span.offset()),
                        ModuleField::Rec(t) => Some(t.span.offset()),
                        _ => None,
                    })
                ),
                Payload::ImportSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Import(i) => Some(i.span.offset()),
                        _ => None,
                    })
                ),
                Payload::FunctionSection(r) => section!(r, function_spans),
                Payload::TableSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Table(t) => Some(t.span.offset()),
                        _ => None,
                    })
                ),
                Payload::MemorySection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Memory(m) => Some(m.span.offset()),
                        _ => None,
                    })
                ),
                Payload::TagSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Tag(t) => Some(t.span.offset()),
                        _ => None,
                    })
                ),
                Payload::GlobalSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Global(g) => Some(g.span.offset()),
                        _ => None,
                    })
                ),
                Payload::ExportSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Export(e) => Some(e.span.offset()),
                        _ => None,
                    })
                ),
                Payload::StartSection { range, .. } => {
                    for field in fields {
                        if let ModuleField::Start(Index::Num(_, span)) = field {
                            self.parts
                                .push((range.start, text.instruction(span.offset(), None)));
                        }
                    }
                }
                Payload::ElementSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Elem(e) => Some(e.span.offset()),
                        _ => None,
                    })
                ),
                Payload::DataSection(r) => section!(
                    r,
                    of(&|f| match f {
                        ModuleField::Data(d) => Some(d.span.offset()),
                        _ => None,
                    })
                ),
                Payload::CodeSectionEntry(body) => {
                    let Some(function) = bodies.next() else {
                        continue;
                    };
                    let span = function.span.offset();
                    let field = text.field(span);
                    self.parts.push((body.range().start, field));
                    let FuncKind::Inline { expression, .. } = &function.kind else {
                        continue;
                    };
                    let spans = expression.instr_spans.as_deref().unwrap_or(&[]);
                    let mut offsets = Vec::new();
                    for item in body.get_operators_reader()?.into_iter_with_offsets() {
                        offsets.push(item?.1);
                    }
                    for (i, offset) in offsets.into_iter().enumerate() {
                        let stretch = match spans.get(i) {
                            Some(at) => text.instruction(
                                at.offset(),
                                spans.get(i + 1).map(|next| next.offset()),
                            ),
                            // The `end` the text leaves out: the function's last parenthesis.
                            None => Stretch {
                                start: field.end.saturating_sub(1),
                                end: field.end,
                            },
                        };
                        self.parts.push((offset, stretch));
                        self.code.push((offset, stretch));
                    }
                }
                // What follows the last section with a text belongs to none.
                _ => {}
            }
        }
        Ok(())
    }
}

/// The functions by index: the imported ones, then the module's own.
fn functions(fields: &[ModuleField], text: &Text) -> Vec<(Option<String>, Stretch)> {
    let name = |id: Option<wast::token::Id>| {
        // A name the parser made up for an unnamed function is not the text's.
        id.filter(|id| text.names(id.span().offset(), id.name()))
            .map(|id| format!("${}", id.name()))
    };
    let mut found = Vec::new();
    for field in fields {
        if let ModuleField::Import(import) = field {
            for sig in import.item_sigs() {
                if matches!(sig.kind, ItemKind::Func(_) | ItemKind::FuncExact(_)) {
                    found.push((name(sig.id), text.field(import.span.offset())));
                }
            }
        }
    }
    for field in fields {
        if let ModuleField::Func(function) = field {
            found.push((name(function.id), text.field(function.span.offset())));
        }
    }
    found
}
