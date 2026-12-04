//! Byte offsets, which the compiler's spans count, and LSP positions (a line and
//! a column in UTF-16 code units), which the editor counts.

use crate::{Point, Range};
use src_span::SrcSpan;

pub struct Positions {
    /// The byte offset each line starts at.
    starts: Vec<usize>,
}

impl Positions {
    pub fn new(source: &str) -> Self {
        let mut starts = vec![0];
        starts.extend(source.match_indices('\n').map(|(i, _)| i + 1));
        Positions { starts }
    }

    pub fn point(&self, source: &str, byte: usize) -> Point {
        let byte = byte.min(source.len());
        let line = self.starts.partition_point(|&s| s <= byte) - 1;
        let start = self.starts[line];
        // A span can end inside a character only if the compiler is wrong; count
        // up to the character boundary below.
        let mut end = byte;
        while !source.is_char_boundary(end) {
            end -= 1;
        }
        let character = source[start..end].encode_utf16().count();
        Point {
            line: line as u32,
            character: character as u32,
        }
    }

    pub fn range(&self, source: &str, span: SrcSpan) -> Range {
        Range {
            start: self.point(source, span.start as usize),
            end: self.point(source, span.end as usize),
        }
    }

    /// The byte offset of an LSP position, clamped to the line's end.
    pub fn byte(&self, source: &str, line: u32, character: u32) -> usize {
        let Some(&start) = self.starts.get(line as usize) else {
            return source.len();
        };
        let end = self
            .starts
            .get(line as usize + 1)
            .map_or(source.len(), |&e| e - 1);
        let mut units = 0;
        for (i, c) in source[start..end].char_indices() {
            if units >= character {
                return start + i;
            }
            units += c.len_utf16() as u32;
        }
        end
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_through_utf16_columns() {
        let source = "let a = \"😀\"\nlet b = 1\n";
        let positions = Positions::new(source);
        let at = source.find("\"😀\"").unwrap() + "\"😀".len();
        let point = positions.point(source, at);
        assert_eq!((point.line, point.character), (0, 11));
        assert_eq!(positions.byte(source, 0, 11), at);
        assert_eq!(positions.byte(source, 1, 4), source.find("b =").unwrap());
        assert_eq!(positions.byte(source, 9, 0), source.len());
    }
}
