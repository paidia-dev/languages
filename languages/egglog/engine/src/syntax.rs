//! egglog's s-expressions with their places, read as its own parser reads them but past every
//! mistake: the parser stops at the first one, and an editor shows the names of the rest.

/// A list, or anything else (a name, a number, a string, a stray parenthesis).
#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub start: usize,
    pub end: usize,
    /// The items of a list.
    pub items: Option<Vec<Node>>,
}

impl Node {
    pub fn text<'a>(&self, text: &'a str) -> &'a str {
        &text[self.start..self.end]
    }

    pub fn list(&self) -> &[Node] {
        self.items.as_deref().unwrap_or_default()
    }

    /// The node at or inside this one that starts at a byte.
    pub fn starting_at(&self, start: usize) -> Option<&Node> {
        if self.start == start {
            return Some(self);
        }
        if start < self.start || self.end <= start {
            return None;
        }
        self.list().iter().find_map(|n| n.starting_at(start))
    }

    /// The name a list starts with.
    pub fn head<'a>(&self, text: &'a str) -> &'a str {
        match self.list().first() {
            Some(first) if first.items.is_none() => first.text(text),
            _ => "",
        }
    }
}

/// The forms at the top of the document.
pub fn read(text: &str) -> Vec<Node> {
    let mut top = Vec::new();
    // The lists that are open: where each starts, and what it holds so far.
    let mut open: Vec<(usize, Vec<Node>)> = Vec::new();
    let mut chars = text.char_indices().peekable();
    while let Some((start, c)) = chars.next() {
        let node = match c {
            c if c.is_whitespace() => continue,
            ';' => {
                while chars.next_if(|(_, c)| *c != '\n').is_some() {}
                continue;
            }
            '(' => {
                open.push((start, Vec::new()));
                continue;
            }
            ')' => match open.pop() {
                Some((start_of_list, items)) => Node {
                    start: start_of_list,
                    end: start + 1,
                    items: Some(items),
                },
                None => Node { start, end: start + 1, items: None },
            },
            '"' => {
                let mut escaped = false;
                for (_, c) in chars.by_ref() {
                    match c {
                        _ if escaped => escaped = false,
                        '\\' => escaped = true,
                        '"' => break,
                        _ => {}
                    }
                }
                let end = chars.peek().map_or(text.len(), |(i, _)| *i);
                Node { start, end, items: None }
            }
            _ => {
                while (chars.next_if(|(_, c)| !c.is_whitespace() && !";()".contains(*c))).is_some()
                {
                }
                let end = chars.peek().map_or(text.len(), |(i, _)| *i);
                Node { start, end, items: None }
            }
        };
        match open.last_mut() {
            Some((_, items)) => items.push(node),
            None => top.push(node),
        }
    }
    // What is not closed ends with the document.
    while let Some((start, items)) = open.pop() {
        let node = Node { start, end: text.trim_end().len(), items: Some(items) };
        match open.last_mut() {
            Some((_, items)) => items.push(node),
            None => top.push(node),
        }
    }
    top
}

/// What a form declares.
#[derive(Debug, Clone, PartialEq)]
pub struct Declaration {
    pub name: Node,
    /// `sort`, `constructor`, `function`, `relation`, `ruleset`, `primitive`, `scheduler`,
    /// `global`.
    pub kind: &'static str,
    /// The form that says it: the variant of a `datatype`, else the command.
    pub form: Node,
}

/// Adds what `form` declares, in the order it does.
pub fn declarations(text: &str, form: &Node, found: &mut Vec<Declaration>) {
    let items = form.list();
    let mut add = |name: Option<&Node>, kind, form: &Node| {
        if let Some(name) = name.filter(|n| n.items.is_none()) {
            found.push(Declaration { name: name.clone(), kind, form: form.clone() });
        }
    };
    let named = items.get(1);
    match form.head(text) {
        "sort" => add(named, "sort", form),
        "datatype" => {
            add(named, "sort", form);
            for variant in items.iter().skip(2).filter(|v| v.items.is_some()) {
                add(variant.list().first(), "constructor", variant);
            }
        }
        "datatype*" => {
            for sort in items.iter().skip(1).filter(|v| v.items.is_some()) {
                if sort.head(text) == "sort" {
                    add(sort.list().get(1), "sort", sort);
                    continue;
                }
                add(sort.list().first(), "sort", sort);
                for variant in sort.list().iter().skip(1).filter(|v| v.items.is_some()) {
                    add(variant.list().first(), "constructor", variant);
                }
            }
        }
        "constructor" => add(named, "constructor", form),
        "function" => add(named, "function", form),
        "relation" => add(named, "relation", form),
        "ruleset" | "unstable-combined-ruleset" => add(named, "ruleset", form),
        "let" => add(named, "global", form),
        "primitive" => add(named, "primitive", form),
        "let-scheduler" => add(named, "scheduler", form),
        "with-dynamic-cost" => {
            for command in items.iter().skip(1) {
                declarations(text, command, found);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(text: &str) -> Vec<String> {
        let mut found = Vec::new();
        for form in read(text) {
            declarations(text, &form, &mut found);
        }
        (found.iter())
            .map(|d| format!("{} {}", d.kind, d.name.text(text)))
            .collect()
    }

    #[test]
    fn reads_past_comments_strings_and_mistakes() {
        let text = "(a \"x)\\\"\" (b)) ; (c\n) (d (e";
        let forms = read(text);
        let shown: Vec<_> = forms.iter().map(|f| f.text(text)).collect();
        assert_eq!(shown, ["(a \"x)\\\"\" (b))", ")", "(d (e"]);
        assert_eq!(forms[0].list().len(), 3);
        assert_eq!(forms[2].list()[1].head(text), "e");
    }

    #[test]
    fn finds_what_each_form_declares() {
        assert_eq!(
            names("(datatype Math (Num i64) (Add Math Math))\n(let $x (Num 1))"),
            ["sort Math", "constructor Num", "constructor Add", "global $x"],
        );
        assert_eq!(
            names("(datatype* (A (F B)) (sort B (Vec A)))(with-dynamic-cost (datatype C (G)))"),
            ["sort A", "constructor F", "sort B", "sort C", "constructor G"],
        );
    }
}
