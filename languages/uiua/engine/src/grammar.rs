//! The package's TextMate grammar, printed from the interpreter's own list of primitives:
//! `languages/uiua/uiua.tmLanguage.json`, which the test below holds equal to it
//! (`UPDATE_GRAMMAR=1 cargo test` writes it).

use serde_json::{Value as Json, json};
use uiua::Primitive;

/// The characters of `primitives`, as a class of a regular expression, and their names.
fn matching(primitives: &[Primitive]) -> String {
    let mut class = String::new();
    let mut names = Vec::new();
    for primitive in primitives {
        let ascii = primitive.ascii().map(|a| a.to_string());
        let characters = primitive.glyph().into_iter().chain(
            ascii
                .as_deref()
                .filter(|a| a.chars().count() == 1)
                .and_then(|a| a.chars().next()),
        );
        for c in characters {
            if "\\]^-[&~".contains(c) {
                class.push('\\');
            }
            class.push(c);
        }
        names.push(name(*primitive));
    }
    names.sort_by_key(|n| (std::cmp::Reverse(n.len()), n.clone()));
    let names = format!("(?<![a-zA-Z&$])(?:{})(?![a-zA-Z])", names.join("|"));
    if class.is_empty() {
        names
    } else {
        format!("[{class}]|{names}")
    }
}

/// A name and its short forms: the formatter takes any beginning that names only this primitive.
fn name(primitive: Primitive) -> String {
    let name = primitive.name();
    if primitive.glyph().is_none() && primitive.ascii().is_none() {
        return name.to_string();
    }
    let shortest = (2..=name.len())
        .find(|&n| name.get(..n).and_then(Primitive::from_format_name) == Some(primitive))
        .unwrap_or(name.len());
    let mut pattern = name[..shortest].to_string();
    let rest = &name[shortest..];
    for c in rest.chars() {
        pattern.push_str("(?:");
        pattern.push(c);
    }
    pattern.push_str(&")?".repeat(rest.chars().count()));
    pattern
}

pub fn grammar() -> Json {
    let all: Vec<Primitive> = Primitive::non_deprecated().collect();
    let of = |keep: &dyn Fn(&Primitive) -> bool| {
        matching(&all.iter().copied().filter(|p| keep(p)).collect::<Vec<_>>())
    };
    let escape = json!({
        "name": "constant.character.escape.uiua",
        "match": r"\\(?:x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|u\{[0-9A-Fa-f]*\}|.)",
    });
    let placeholder = json!({ "name": "constant.other.placeholder.uiua", "match": r"(?<!\\)_" });
    json!({
        "name": "uiua",
        "displayName": "Uiua",
        "scopeName": "source.uiua",
        "fileTypes": ["ua"],
        "patterns": [
            { "name": "comment.line.number-sign.uiua", "match": "#.*$" },
            {
                "name": "string.unquoted.multiline.uiua",
                "begin": r"\$\$ ",
                "end": "$",
                "patterns": [escape, placeholder],
            },
            { "name": "string.unquoted.multiline.uiua", "match": r"\$ .*$" },
            {
                "name": "string.quoted.double.uiua",
                "begin": r#"\$""#,
                "end": r#""|$"#,
                "patterns": [escape, placeholder],
            },
            {
                "name": "string.quoted.double.uiua",
                "begin": "\"",
                "end": "\"|$",
                "patterns": [escape],
            },
            {
                "name": "constant.character.uiua",
                "match": r"@(?:\\(?:x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|u\{[0-9A-Fa-f]*\}|.)|.)",
            },
            { "name": "entity.name.label.uiua", "match": r"\$[a-zA-Z]+" },
            {
                "name": "constant.numeric.uiua",
                "match": r"[¯`]?(?:\d+(?:\.\d+)?(?:e[+\-¯`]?\d+)?|[ηπτ∞])(?:/\d+(?:\.\d+)?)?",
            },
            { "name": "punctuation.separator.strand.uiua", "match": "[_‿]" },
            {
                "match": "^\\s*([a-zA-Z][a-zA-Z]*[₀-₉]*[!‼]*|[^\\s\\w←=()\\[\\]{}\"#$@]+)\\s*(←|=(?!=)|↚)",
                "captures": {
                    "1": { "name": "entity.name.function.uiua" },
                    "2": { "name": "keyword.operator.assignment.uiua" },
                },
            },
            { "name": "constant.language.uiua", "match": of(&|p| p.is_constant()) },
            { "name": "keyword.control.modifier.uiua", "match": of(&|p| p.is_modifier()) },
            {
                "name": "support.function.uiua",
                "match": of(&|p| !p.is_modifier() && !p.is_constant()),
            },
            { "name": "variable.other.uiua", "match": "[a-zA-Z]+[!‼]*" },
        ],
    })
}

#[cfg(test)]
mod tests {
    use serde_json::Value as Json;

    #[test]
    fn the_checked_in_grammar_is_the_printed_one() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/uiua.tmLanguage.json");
        let printed = super::grammar();
        if std::env::var_os("UPDATE_GRAMMAR").is_some() {
            std::fs::write(path, serde_json::to_string_pretty(&printed).unwrap()).unwrap();
        }
        let file: Json = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!(file, printed);
    }
}
