//! Hover and completion, from the typed syntax tree of the last program analysed
//! and the interfaces of the standard library.
//!
//! Hover covers expressions, patterns, arguments and type annotations: the
//! type, and the documentation of what a name refers to. Completion offers the
//! members of an imported module after `module.`, module names after `import`,
//! and otherwise keywords, the program's own definitions and its imports.

use crate::{Analysed, Positions};
use ecow::EcoString;
use gleam_core::{
    build::Located,
    type_::{ModuleInterface, Type, ValueConstructor, printer::{Names, Printer}},
};
use serde::Serialize;

#[derive(Serialize)]
struct Hover {
    markdown: String,
    range: crate::Range,
}

/// Doc comments keep the space after `///`.
fn documentation(text: &str) -> String {
    text.lines()
        .map(|line| line.strip_prefix(' ').unwrap_or(line))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

/// A type as the editor shows it: the prelude's types are not qualified.
fn print(type_: &Type, names: &Names) -> String {
    Printer::new(names).print_type(type_).replace("gleam.", "").to_string()
}

fn block(type_: &Type, names: &Names, text: &str) -> String {
    let type_ = print(type_, names);
    let text = documentation(text);
    if text.is_empty() {
        format!("```gleam\n{type_}\n```")
    } else {
        format!("```gleam\n{type_}\n```\n\n{text}")
    }
}

pub fn hover(analysed: &Analysed, line: u32, character: u32) -> Option<String> {
    let module = analysed.module.as_ref()?;
    let source = &analysed.source;
    let positions = Positions::new(source);
    let byte = positions.byte(source, line, character) as u32;
    let names = &module.ast.names;
    let (markdown, span) = match module.ast.find_node(byte)? {
        Located::Expression { expression, .. } => (
            block(
                &expression.type_(),
                names,
                expression.get_documentation().unwrap_or_default(),
            ),
            expression.location(),
        ),
        Located::Pattern(pattern) => (
            block(
                &pattern.type_(),
                names,
                pattern.get_documentation().unwrap_or_default(),
            ),
            pattern.location(),
        ),
        Located::Arg(argument) => (block(&argument.type_, names, ""), argument.location),
        Located::ModuleFunction(function) => {
            let type_ = Type::Fn {
                arguments: function.arguments.iter().map(|a| a.type_.clone()).collect(),
                return_: function.return_type.clone(),
            };
            let documentation = function
                .documentation
                .as_ref()
                .map(|(_, doc)| doc.as_str())
                .unwrap_or_default();
            (block(&type_, names, documentation), function.location)
        }
        Located::Annotation { ast, type_ } => (
            format!(
                "```gleam\n{}\n```",
                Printer::new(names).print_type_without_aliases(&type_)
            ),
            ast.location(),
        ),
        _ => return None,
    };
    serde_json::to_string(&Hover {
        markdown,
        range: positions.range(source, span),
    })
    .ok()
}

#[derive(Serialize)]
struct Item {
    label: String,
    kind: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    documentation: Option<String>,
}

const FUNCTION: u8 = 3;
const CONSTRUCTOR: u8 = 4;
const MODULE: u8 = 9;
const KEYWORD: u8 = 14;
const CONSTANT: u8 = 21;

const KEYWORDS: &[&str] = &[
    "as", "assert", "case", "const", "echo", "fn", "if", "import", "let", "opaque", "panic",
    "pub", "todo", "type", "use",
];
const PRELUDE: &[(&str, u8)] = &[
    ("Ok", CONSTRUCTOR),
    ("Error", CONSTRUCTOR),
    ("True", CONSTRUCTOR),
    ("False", CONSTRUCTOR),
    ("Nil", CONSTRUCTOR),
];

fn item(label: &str, value: &ValueConstructor, names: &Names) -> Item {
    use gleam_core::type_::ValueConstructorVariant as V;
    let kind = match &value.variant {
        V::ModuleFn { .. } => FUNCTION,
        V::Record { .. } => CONSTRUCTOR,
        _ => CONSTANT,
    };
    Item {
        label: label.to_string(),
        kind,
        detail: Some(print(&value.type_, names)),
        documentation: value.get_documentation().map(documentation),
    }
}

/// The public values of a module, as items.
fn members(interface: &ModuleInterface) -> Vec<Item> {
    let names = Names::new();
    let mut items: Vec<Item> = interface
        .values
        .iter()
        .filter(|(_, v)| v.publicity.is_public())
        .map(|(label, v)| item(label, v, &names))
        .collect();
    items.sort_by(|a, b| a.label.cmp(&b.label));
    items
}

/// The modules the program imports, as (name, the name it is used by).
fn imports(source: &str) -> Vec<(String, String)> {
    source
        .lines()
        .filter_map(|line| {
            let rest = line.trim_start().strip_prefix("import ")?;
            let module: String = rest
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_' || *c == '/')
                .collect();
            if module.is_empty() {
                return None;
            }
            // `import a/b.{c} as d`: the alias follows the unqualified list.
            let after = rest[module.len()..].rsplit('}').next().unwrap_or("").trim_start();
            let alias = after
                .strip_prefix("as ")
                .map(|a| {
                    a.chars()
                        .take_while(|c| c.is_alphanumeric() || *c == '_')
                        .collect::<String>()
                })
                .filter(|a| !a.is_empty());
            let used = alias.unwrap_or_else(|| module.rsplit('/').next().unwrap_or("").to_string());
            Some((module, used))
        })
        .collect()
}

/// Whether the text before the word is `import ` and nothing but the module path.
fn after_import(head: &str) -> bool {
    head.trim_start()
        .strip_prefix("import")
        .is_some_and(|rest| (rest.trim().is_empty() || rest.starts_with(' ')) && !head.contains('.'))
}

pub fn completion(
    stdlib: &imbl::HashMap<EcoString, ModuleInterface>,
    analysed: &Analysed,
    line: u32,
    character: u32,
) -> String {
    let source = &analysed.source;
    let positions = Positions::new(source);
    let byte = positions.byte(source, line, character);
    let before = &source[..byte];
    let line_start = before.rfind('\n').map_or(0, |i| i + 1);
    let line_text = &before[line_start..];
    let word_start = line_text
        .rfind(|c: char| !(c.is_alphanumeric() || c == '_'))
        .map_or(0, |i| i + line_text[i..].chars().next().map_or(1, char::len_utf8));
    let head = &line_text[..word_start];

    let items: Vec<Item> = if let Some(qualifier) = head.strip_suffix('.') {
        // `module.`: the module's members.
        let name: String = qualifier
            .chars()
            .rev()
            .take_while(|c| c.is_alphanumeric() || *c == '_')
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        imports(source)
            .into_iter()
            .find(|(_, used)| *used == name)
            .and_then(|(module, _)| stdlib.get(module.as_str()))
            .map(members)
            .unwrap_or_default()
    } else if after_import(head) {
        // `import `: the modules there are.
        let mut names: Vec<_> = stdlib
            .values()
            .filter(|m| !m.is_internal)
            .map(|m| m.name.to_string())
            .collect();
        names.sort();
        names
            .into_iter()
            .map(|label| Item {
                label,
                kind: MODULE,
                detail: None,
                documentation: None,
            })
            .collect()
    } else {
        let mut items: Vec<Item> = KEYWORDS
            .iter()
            .map(|k| Item {
                label: k.to_string(),
                kind: KEYWORD,
                detail: None,
                documentation: None,
            })
            .collect();
        items.extend(PRELUDE.iter().map(|(label, kind)| Item {
            label: label.to_string(),
            kind: *kind,
            detail: None,
            documentation: None,
        }));
        items.extend(imports(source).into_iter().map(|(module, used)| Item {
            label: used,
            kind: MODULE,
            detail: Some(module),
            documentation: None,
        }));
        if let Some(module) = &analysed.module {
            let names = &module.ast.names;
            let mut own: Vec<Item> = module
                .ast
                .type_info
                .values
                .iter()
                .map(|(label, v)| item(label, v, names))
                .collect();
            own.sort_by(|a, b| a.label.cmp(&b.label));
            items.extend(own);
        }
        items
    };
    serde_json::to_string(&items).unwrap_or_else(|_| "[]".to_string())
}
