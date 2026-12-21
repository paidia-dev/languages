//! Places in the document: byte offsets to LSP positions, and how far the
//! token, the instruction or the field at an offset reaches. `wast` keeps only
//! where each begins.

use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Position {
    pub line: u32,
    /// In UTF-16 code units, as LSP counts.
    pub character: u32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Range {
    pub start: Position,
    pub end: Position,
}

/// A stretch of the document in bytes, `end` not included.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stretch {
    pub start: usize,
    pub end: usize,
}

pub struct Text<'a> {
    source: &'a str,
    /// The offset each line begins at.
    lines: Vec<usize>,
}

impl<'a> Text<'a> {
    pub fn new(source: &'a str) -> Self {
        let lines = std::iter::once(0)
            .chain(source.match_indices('\n').map(|(i, _)| i + 1))
            .collect();
        Text { source, lines }
    }

    fn position(&self, offset: usize) -> Position {
        let mut offset = offset.min(self.source.len());
        while !self.source.is_char_boundary(offset) {
            offset -= 1;
        }
        let line = self.lines.partition_point(|&start| start <= offset) - 1;
        let character = self.source[self.lines[line]..offset].encode_utf16().count();
        Position {
            line: line as u32,
            character: character as u32,
        }
    }

    pub fn range(&self, stretch: Stretch) -> Range {
        Range {
            start: self.position(stretch.start),
            end: self.position(stretch.end),
        }
    }

    /// The token at `offset`: a string, a parenthesis, or the characters up to
    /// a space or a parenthesis. At the end of the text, its last token.
    pub fn token(&self, offset: usize) -> Stretch {
        let bytes = self.source.as_bytes();
        let end = self.source.trim_end().len();
        let start = if offset >= end {
            let last = self.source[..end].chars().next_back().map_or(0, char::len_utf8);
            end - last
        } else {
            offset
        };
        let end = match bytes.get(start) {
            None => start,
            Some(b'"') => self.string_end(start),
            Some(b'(' | b')') => start + 1,
            Some(_) => self.source[start..]
                .find(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '"' | ';'))
                .map_or(self.source.len(), |n| {
                    let first = self.source[start..].chars().next().map_or(0, char::len_utf8);
                    start + n.max(first)
                }),
        };
        Stretch { start, end }
    }

    /// Where the string that opens at `start` ends, its closing quote included.
    fn string_end(&self, start: usize) -> usize {
        let bytes = self.source.as_bytes();
        let mut at = start + 1;
        while let Some(&byte) = bytes.get(at) {
            match byte {
                b'\\' => at += 2,
                b'"' => return at + 1,
                b'\n' => return at,
                _ => at += 1,
            }
        }
        self.source.len()
    }

    /// Where the comment that begins at `at` ends, if one does.
    fn comment_end(&self, at: usize) -> Option<usize> {
        let rest = &self.source[at..];
        if rest.starts_with(";;") {
            return Some(at + rest.find('\n').unwrap_or(rest.len()));
        }
        if !rest.starts_with("(;") {
            return None;
        }
        let bytes = self.source.as_bytes();
        let (mut depth, mut at) = (0usize, at);
        while at < bytes.len() {
            if bytes[at..].starts_with(b"(;") {
                depth += 1;
                at += 2;
            } else if bytes[at..].starts_with(b";)") {
                depth -= 1;
                at += 2;
                if depth == 0 {
                    return Some(at);
                }
            } else {
                at += 1;
            }
        }
        Some(bytes.len())
    }

    /// The instruction at `offset` with its immediates: up to a parenthesis, a
    /// comment, the end of the line, or the next instruction's offset.
    pub fn instruction(&self, offset: usize, next: Option<usize>) -> Stretch {
        let bytes = self.source.as_bytes();
        let limit = next.filter(|&n| n > offset).unwrap_or(bytes.len());
        let mut at = offset;
        while at < limit {
            match bytes[at] {
                b'(' | b')' | b'\n' => break,
                b'"' => at = self.string_end(at),
                b';' if bytes[at..].starts_with(b";;") => break,
                _ => at += 1,
            }
        }
        let end = at.min(limit).min(bytes.len());
        let end = offset + self.source.get(offset..end).unwrap_or("").trim_end().len();
        // The `end` of a folded instruction is its closing parenthesis.
        if end == offset {
            return self.token(offset);
        }
        Stretch { start: offset, end }
    }

    /// The parenthesis that closes the field whose keyword is at `offset`, or
    /// the end of the text.
    pub fn close(&self, offset: usize) -> usize {
        let bytes = self.source.as_bytes();
        let (mut depth, mut at) = (1usize, offset);
        while at < bytes.len() {
            if let Some(end) = self.comment_end(at) {
                at = end;
                continue;
            }
            match bytes[at] {
                b'"' => {
                    at = self.string_end(at);
                    continue;
                }
                b'(' => depth += 1,
                b')' => {
                    depth -= 1;
                    if depth == 0 {
                        return at;
                    }
                }
                _ => {}
            }
            at += 1;
            while at < bytes.len() && !self.source.is_char_boundary(at) {
                at += 1;
            }
        }
        bytes.len()
    }

    /// What of `stretch` is on its first line.
    pub fn first_line(&self, stretch: Stretch) -> Stretch {
        let line = self.source[stretch.start..stretch.end]
            .lines()
            .next()
            .unwrap_or("");
        Stretch {
            start: stretch.start,
            end: stretch.start + line.trim_end().len(),
        }
    }

    /// Whether `$name` is written at `offset`.
    pub fn names(&self, offset: usize, name: &str) -> bool {
        self.source.get(offset..).is_some_and(|rest| {
            rest.starts_with(&format!("${name}")) || rest.starts_with(&format!("$\"{name}\""))
        })
    }

    /// The whole field whose keyword is at `offset`, its parentheses included.
    pub fn field(&self, offset: usize) -> Stretch {
        let before = self.source[..offset.min(self.source.len())].trim_end();
        let start = if before.ends_with('(') {
            before.len() - 1
        } else {
            offset
        };
        Stretch {
            start,
            end: (self.close(offset) + 1).min(self.source.len()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slice(source: &str, s: Stretch) -> &str {
        &source[s.start..s.end]
    }

    #[test]
    fn positions_count_utf16() {
        let text = Text::new("(;é𝄞;)\n x");
        assert_eq!(
            text.range(Stretch { start: 8, end: 12 }).start,
            Position { line: 0, character: 5 }
        );
        assert_eq!(text.position(12), Position { line: 1, character: 1 });
    }

    #[test]
    fn a_token_is_a_word_a_string_or_a_parenthesis() {
        let source = "(import \"a \\\" b\" $x)";
        let text = Text::new(source);
        assert_eq!(slice(source, text.token(1)), "import");
        assert_eq!(slice(source, text.token(8)), "\"a \\\" b\"");
        assert_eq!(slice(source, text.token(0)), "(");
        assert_eq!(slice(source, text.token(source.len())), ")");
    }

    #[test]
    fn an_instruction_ends_with_its_immediates() {
        let source = "i32.load offset=4 local.get 0 ;; c\n(i32.const 5)";
        let text = Text::new(source);
        assert_eq!(slice(source, text.instruction(0, Some(18))), "i32.load offset=4");
        assert_eq!(slice(source, text.instruction(18, None)), "local.get 0");
        assert_eq!(slice(source, text.instruction(36, None)), "i32.const 5");
    }

    #[test]
    fn a_field_ends_at_its_own_parenthesis() {
        let source = "(func (;)(;x;);) \")\" ;; )\n (nop)) (func)";
        let text = Text::new(source);
        assert_eq!(text.close(1), 32);
        assert_eq!(text.field(1).start, 0);
    }
}
