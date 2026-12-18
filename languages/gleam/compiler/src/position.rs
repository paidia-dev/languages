//! Byte offsets, which the compiler's spans count, and LSP positions (a line and
//! a column in UTF-16 code units), which the editor counts.

use crate::Point;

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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_columns_in_utf16() {
        let source = "let a = \"😀\"\nlet b = 1\n";
        let positions = Positions::new(source);
        let at = source.find("\"😀\"").unwrap() + "\"😀".len();
        let point = positions.point(source, at);
        assert_eq!((point.line, point.character), (0, 11));
        let point = positions.point(source, source.find("b =").unwrap());
        assert_eq!((point.line, point.character), (1, 4));
    }
}
