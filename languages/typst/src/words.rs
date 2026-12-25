//! The words of a page, which its picture does not carry: for a reader who does not see it, for
//! the text to select, and to find the characters that no font draws.

use std::collections::HashMap;
use std::ops::Range;

use typst::World;
use typst::diag::SourceDiagnostic;
use typst::foundations::{Content, Smart};
use typst::introspection::{Location, Tag};
use typst::layout::{Abs, Em, Frame, FrameItem, GridCell, GridElem, PlaceElem, Point, Transform};
use typst::math::EquationElem;
use typst::model::{
    BibliographyElem, EnumElem, FigureCaption, FigureElem, FootnoteEntry, HeadingElem, ListElem,
    OutlineElem, OutlineEntry, ParElem, QuoteElem, TableCell, TableElem, TermsElem, TitleElem,
};
use typst::pdf::{PdfMarkerTag, PdfMarkerTagKind};
use typst::syntax::{DiagSpan, Span, SyntaxKind};
use typst::text::{RawElem, RawLine, TextItem, is_default_ignorable};
use typst::visualize::ImageElem;
use typst_layout::PagedDocument;
use unicode_normalization::UnicodeNormalization;

const SOFT_HYPHEN: char = '\u{ad}';

/// How many UTF-16 units a host reads of a title (the framework's docs/protocol.md §5.3).
const TITLE: usize = 300;

/// At most so many warnings about characters; the last says how many places more there are.
const PLACES: usize = 20;
/// Of the characters of one place, so many are named.
const NAMED: usize = 20;

/// The text of a page. Typst says in the page where a paragraph, a list's item, a line of code, a
/// row of a table and their like begin, and each begins a line. The rest (a `block`, a `\`) begins
/// one by its place, unless Typst itself broke the line there. An equation is read as its `alt`;
/// that of a figure or an image is a line before what it holds.
pub fn of(frame: &Frame, world: &dyn World) -> String {
    let mut words = Words {
        world,
        text: String::new(),
        last: None,
        held: false,
        open: Vec::new(),
        rows: vec![Row::default()],
        code: false,
        code_from: 0,
        equation: false,
        told: false,
        alt: None,
    };
    words.frame(frame, Transform::identity());
    let lines: Vec<&str> = words.text.lines().map(str::trim_end).collect();
    lines.join("\n").trim_matches('\n').to_string()
}

struct Words<'a> {
    world: &'a dyn World,
    text: String,
    /// What the next text is compared with; none at the start of a line.
    last: Option<Piece>,
    /// The text ends in the mark of a list's item or in a cell: what follows stays on its line.
    held: bool,
    /// The elements whose end does something.
    open: Vec<(Location, End)>,
    /// The row of each open table; the first is for a table that began on another page.
    rows: Vec<Row>,
    /// In a line of code, and where the text of the last one begins.
    code: bool,
    code_from: usize,
    /// In an equation, and whether its `alt` stands for it.
    equation: bool,
    told: bool,
    /// The last `alt` of a figure or an image, and how long the text was with it.
    alt: Option<(String, usize)>,
}

/// Where a piece of text is on the page and in the source.
struct Piece {
    from: Point,
    to: Point,
    size: Abs,
    /// Where it starts and ends in the source: a node, and the byte in it.
    start: (Span, usize),
    end: (Span, usize),
    /// Typst broke the line after it, at a space or in a word.
    broken: bool,
}

impl Piece {
    fn equation(span: Span, from: Point, to: Point, size: Abs) -> Piece {
        Piece { from, to, size, start: (span, 0), end: (span, usize::MAX), broken: false }
    }
}

#[derive(Clone, Copy, Default)]
struct Row {
    y: Option<usize>,
    /// Where its text begins.
    from: usize,
}

enum End {
    Line,
    /// Of the mark of a list's item.
    Mark,
    Table,
    Code,
    /// Of an equation in a line, or on its own.
    Inline(Span),
    Block,
}

impl Words<'_> {
    fn frame(&mut self, frame: &Frame, transform: Transform) {
        for (at, item) in frame.items() {
            match item {
                FrameItem::Group(group) => {
                    let moved = transform.pre_concat(Transform::translate(at.x, at.y));
                    self.frame(&group.frame, moved.pre_concat(group.transform));
                }
                FrameItem::Text(text) => {
                    let end = Point::new(at.x + text.width(), at.y);
                    self.item(text, at.transform(transform), end.transform(transform));
                }
                FrameItem::Tag(Tag::Start(element, _)) if !self.told => {
                    if let Some(end) = self.start(element, at.transform(transform)) {
                        self.open.extend(element.location().map(|location| (location, end)));
                    }
                }
                FrameItem::Tag(Tag::End(location, ..)) => {
                    if let Some(i) = self.open.iter().rposition(|(open, _)| open == location) {
                        let (_, end) = self.open.remove(i);
                        self.end(end, at.transform(transform));
                    }
                }
                _ => {}
            }
        }
    }

    fn start(&mut self, element: &Content, at: Point) -> Option<End> {
        if let Some(equation) = element.to_packed::<EquationElem>() {
            if self.equation {
                return None;
            }
            let block = *equation.block.as_option() == Some(true);
            if block {
                self.line();
            } else {
                // The tag is on the line, where the first letter may be above it.
                self.follow(&Piece::equation(element.span(), at, at, Abs::zero()), false);
                self.last = None;
            }
            self.equation = true;
            if let Some(Some(alt)) = equation.alt.as_option() {
                self.push(alt);
                self.told = true;
            }
            return Some(if block { End::Block } else { End::Inline(element.span()) });
        }
        if let Some(line) = element.to_packed::<RawLine>() {
            // Each line, also one after an empty one.
            let empty = self.text.len() == self.code_from;
            if line.number > 1 && !self.held && (empty || !self.text.ends_with('\n')) {
                self.text.push('\n');
                self.last = None;
            }
            self.code = true;
            self.code_from = self.text.len();
            return Some(End::Code);
        }
        if let Some(cell) = element.to_packed::<TableCell>() {
            self.cell(cell.y.as_option());
            return None;
        }
        if let Some(cell) = element.to_packed::<GridCell>() {
            self.cell(cell.y.as_option());
            return None;
        }
        if element.is::<TableElem>() || element.is::<GridElem>() {
            self.line();
            self.rows.push(Row::default());
            return Some(End::Table);
        }
        if let Some(image) = element.to_packed::<ImageElem>() {
            if let Some(Some(alt)) = image.alt.as_option() {
                self.line();
                self.alt(alt);
            }
            return None;
        }
        if let Some(marker) = element.to_packed::<PdfMarkerTag>() {
            return match marker.kind {
                PdfMarkerTagKind::ListItemLabel => {
                    self.line();
                    Some(End::Mark)
                }
                PdfMarkerTagKind::ListItemBody => Some(End::Line),
                PdfMarkerTagKind::TermsItemBody | PdfMarkerTagKind::BibEntry => {
                    self.line();
                    Some(End::Line)
                }
                _ => None,
            };
        }
        if !is_block(element) {
            return None;
        }
        self.line();
        if let Some(figure) = element.to_packed::<FigureElem>()
            && let Some(Some(alt)) = figure.alt.as_option()
        {
            self.alt(alt);
        }
        Some(End::Line)
    }

    fn end(&mut self, end: End, at: Point) {
        match end {
            End::Line => self.end_line(),
            End::Mark => self.hold(),
            End::Table => {
                self.rows.pop();
                self.end_line();
            }
            End::Code => self.code = false,
            End::Block => {
                (self.equation, self.told) = (false, false);
                self.end_line();
            }
            End::Inline(span) => {
                (self.equation, self.told) = (false, false);
                let (mut from, mut to, mut size) = (at, at, Abs::zero());
                if let Some(last) = &self.last {
                    (from.x, to.x) = (at.x.min(last.from.x), at.x.max(last.to.x));
                    size = last.size;
                }
                self.last = Some(Piece::equation(span, from, to, size));
            }
        }
    }

    /// What follows is on a line of its own, or on that of the mark or the cells before it.
    fn line(&mut self) {
        if !self.held {
            self.end_line();
        }
    }

    fn end_line(&mut self) {
        if !self.text.is_empty() && !self.text.ends_with('\n') {
            self.text.push('\n');
        }
        self.held = false;
        self.last = None;
    }

    fn hold(&mut self) {
        self.text.push(' ');
        self.held = true;
        self.last = None;
    }

    /// The cells of a row are on one line, but not after one that has several lines.
    fn cell(&mut self, y: &Option<Smart<usize>>) {
        let y = y.and_then(Smart::custom);
        let Some(&row) = self.rows.last() else { return };
        if row.y != y || y.is_none() {
            // The first row of a table in a list is on the line of its mark.
            if row.y.is_some() {
                self.end_line();
            } else {
                self.line();
            }
            self.rows.pop();
            self.rows.push(Row { y, from: self.text.len() });
            return;
        }
        let before = self.text[row.from..].trim_end();
        if before.contains('\n') {
            self.end_line();
        } else if !before.is_empty() {
            self.text.truncate(row.from + before.len());
            self.hold();
        }
    }

    /// The `alt` of a figure or an image, once where both have the same.
    fn alt(&mut self, alt: &str) {
        let said = self.alt.as_ref().is_some_and(|(last, at)| last == alt && *at == self.text.len());
        if !said {
            self.push(alt);
            self.end_line();
            self.alt = Some((alt.into(), self.text.len()));
        }
    }

    fn push(&mut self, text: &str) {
        self.held = false;
        for c in text.chars() {
            match c {
                _ if c.is_whitespace() => self.text.push(' '),
                // The italic and bold letters of formulas, which many screen readers pass over.
                'ℎ' | '\u{1d400}'..='\u{1d7ff}' => self.text.extend([c].into_iter().nfkc()),
                SOFT_HYPHEN => {}
                // What XML, and so the SVG, does not take.
                '\u{fffe}' | '\u{ffff}' => {}
                _ if c.is_control() => {}
                _ => self.text.push(c),
            }
        }
    }

    fn item(&mut self, item: &TextItem, from: Point, to: Point) {
        let Some(first) = item.glyphs.iter().min_by_key(|glyph| glyph.range.start) else { return };
        let Some(last) = item.glyphs.iter().max_by_key(|glyph| glyph.range.end) else { return };
        let mut ending = item.text[last.range()].chars();
        // Typst keeps the space at which it broke a line, without a width.
        let trimmed = last.x_advance == Em::zero()
            && ending.all(|c| c.is_whitespace() || is_default_ignorable(c));
        let piece = Piece {
            from,
            to,
            size: item.size,
            start: (first.span.0, first.span.1.into()),
            end: (last.span.0, usize::from(last.span.1) + last.range().len()),
            broken: trimmed || item.text.ends_with(SOFT_HYPHEN),
        };
        // The words of an equation with an `alt` count for their place alone.
        if !self.told {
            self.follow(&piece, item.text.starts_with(char::is_whitespace));
            self.push(&item.text);
        }
        self.last = Some(piece);
    }

    /// Writes what is between the text so far and the next piece: nothing, a space or a line's end.
    /// `spaced`: the next one begins with a space.
    fn follow(&mut self, next: &Piece, spaced: bool) {
        let Some(last) = &self.last else { return };
        let size = last.size.max(next.size);
        let near = size * 0.15;
        let away = (next.from.y - last.to.y).abs();
        let ahead = next.from.x - last.to.x;
        // On the line, or right beside it, as an equation in a box.
        let level = away < size * 0.5 || (ahead.abs() < near && away < size * 1.5);
        if level || self.equation {
            let apart = !level || ahead.max(last.from.x - next.to.x) >= near;
            if apart && !spaced && !self.text.ends_with(' ') {
                self.text.push(' ');
            }
        } else if !(last.broken || self.code || self.adjoin(last.end, next.start)) {
            self.end_line();
        }
    }

    /// Whether nothing but signs of markup is between two places of the source: then only Typst can
    /// have broken the line there, as in an address or in Japanese.
    fn adjoin(&self, end: (Span, usize), start: (Span, usize)) -> bool {
        if end.0 == start.0 && !end.0.is_detached() {
            return end.1 == start.1;
        }
        let find = |span: Span| {
            let source = self.world.source(span.id()?).ok()?;
            let node = source.find(span)?;
            let own = matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText);
            let range = node.range();
            Some((source, range, own))
        };
        // Of a node that is not its own text, such as a string, the whole.
        let (Some((source, a, a_own)), Some((other, b, b_own))) = (find(end.0), find(start.0)) else {
            return false;
        };
        let from = if a_own { a.start.saturating_add(end.1) } else { a.end };
        let to = if b_own { b.start + start.1 } else { b.start };
        let between = source.text().get(from..to);
        source.id() == other.id()
            && between.is_some_and(|text| text.chars().all(|c| "*_$]".contains(c)))
    }
}

/// Whether an element is on lines of its own.
fn is_block(element: &Content) -> bool {
    if let Some(raw) = element.to_packed::<RawElem>() {
        return *raw.block.as_option() == Some(true);
    }
    if let Some(quote) = element.to_packed::<QuoteElem>() {
        return *quote.block.as_option() == Some(true);
    }
    element.is::<ParElem>()
        || element.is::<HeadingElem>()
        || element.is::<TitleElem>()
        || element.is::<ListElem>()
        || element.is::<EnumElem>()
        || element.is::<TermsElem>()
        || element.is::<FigureElem>()
        || element.is::<FigureCaption>()
        || element.is::<FootnoteEntry>()
        || element.is::<OutlineElem>()
        || element.is::<OutlineEntry>()
        || element.is::<BibliographyElem>()
        || element.is::<PlaceElem>()
}

/// An SVG of Typst's with the text as its title, the start of a long one.
pub fn titled(svg: String, text: &str) -> String {
    let mut title = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.encode_utf16().count() > TITLE {
        let mut units = 0;
        let mut fits = |c: char| {
            units += c.len_utf16();
            units < TITLE
        };
        let kept: String = title.chars().take_while(|&c| fits(c)).collect();
        // Whole words, where there are any.
        let kept = kept.rsplit_once(' ').map_or(kept.as_str(), |(words, _)| words);
        title = format!("{kept}…");
    }
    let title = title.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    // Typst writes the root's tag first, and no `>` in it.
    svg.replacen('>', &format!("><title>{title}</title>"), 1)
}

/// A warning at each place with characters that no font draws: Typst says nothing of them.
pub fn undrawn(document: &PagedDocument, world: &dyn World) -> Vec<SourceDiagnostic> {
    let mut places = Vec::new();
    let mut known = HashMap::new();
    for page in document.pages() {
        collect(&page.frame, &mut places, &mut known);
    }
    let more = places.len().saturating_sub(PLACES);
    places.truncate(PLACES);
    let last = places.len().saturating_sub(1);
    let warning = |(i, place): (usize, Place)| {
        let mut named: String = place.characters.chars().take(NAMED).collect();
        if named.len() < place.characters.len() {
            named.push('…');
        }
        let mut message = format!("the fonts of this text lack these characters: {named}");
        if more > 0 && i == last {
            message.push_str(&format!("\nand characters in {more} more places"));
        }
        SourceDiagnostic::warning(place.span(world), message)
    };
    places.into_iter().enumerate().map(warning).collect()
}

/// A piece of the source with characters that are not drawn.
struct Place {
    span: Span,
    /// Where they are in it, in bytes.
    range: Range<usize>,
    /// Each of them once.
    characters: String,
}

impl Place {
    fn span(&self, world: &dyn World) -> DiagSpan {
        let found = self.span.id().and_then(|id| world.source(id).ok());
        let text = found.as_ref().and_then(|source| {
            let node = source.find(self.span)?;
            // The text of any other node, such as a string, need not be what the source has.
            matches!(node.kind(), SyntaxKind::Text | SyntaxKind::MathText).then(|| {
                let all = node.range();
                let at = |offset: usize| (all.start + offset).min(all.end);
                DiagSpan::from_range(source.id(), at(self.range.start)..at(self.range.end))
            })
        });
        text.unwrap_or_else(|| self.span.into())
    }
}

fn collect(frame: &Frame, places: &mut Vec<Place>, known: &mut HashMap<Span, usize>) {
    for (_, item) in frame.items() {
        match item {
            FrameItem::Group(group) => collect(&group.frame, places, known),
            FrameItem::Text(text) => {
                // Glyph 0 of a font stands for a character that it does not have.
                let mut glyphs: Vec<_> = text.glyphs.iter().filter(|glyph| glyph.id == 0).collect();
                // They stand from left to right, also where one reads from right to left.
                glyphs.sort_by_key(|glyph| glyph.range.start);
                for glyph in glyphs {
                    let said = text.text[glyph.range()].chars();
                    let drawn = |c: &char| !c.is_whitespace() && !is_default_ignorable(*c);
                    let characters: Vec<char> = said.filter(drawn).collect();
                    if characters.is_empty() {
                        continue;
                    }
                    let (span, offset) = glyph.span;
                    let start = usize::from(offset);
                    let range = start..start + glyph.range().len();
                    let index = *known.entry(span).or_insert_with(|| {
                        places.push(Place { span, range: range.clone(), characters: String::new() });
                        places.len() - 1
                    });
                    let place = &mut places[index];
                    place.range.start = place.range.start.min(range.start);
                    place.range.end = place.range.end.max(range.end);
                    for c in characters {
                        if !place.characters.contains(c) {
                            place.characters.push(c);
                        }
                    }
                }
            }
            _ => {}
        }
    }
}
