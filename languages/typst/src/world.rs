//! The world a Typst document compiles in: one main file, the files beside it by name,
//! the package's fonts, and the reader's date. No file system, no packages, no network.

use std::collections::HashMap;
use std::sync::Arc;

use time::OffsetDateTime;
use typst::diag::{FileError, FileResult, PackageError};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_ide::IdeWorld;

/// What every world shares: the standard library and the fonts.
#[derive(Clone)]
pub struct Shared {
    pub library: Arc<LazyHash<Library>>,
    pub book: Arc<LazyHash<FontBook>>,
    pub fonts: Arc<Vec<Font>>,
}

impl Shared {
    /// `aliases` are `(name, family)`: the family's fonts also answer to `name`. The package
    /// uses it so that Typst's default families (a body, a monospace and a math font, which
    /// it may not ship) resolve to the fonts it does ship.
    pub fn new(mut fonts: Vec<Font>, aliases: &[(String, String)]) -> Shared {
        let mut infos: Vec<_> = fonts.iter().map(|f| f.info().clone()).collect();
        let mut extra = Vec::new();
        for (name, family) in aliases {
            for (font, info) in fonts.iter().zip(&infos) {
                if info.family.eq_ignore_ascii_case(family) {
                    let mut aliased = info.clone();
                    aliased.family = name.clone();
                    extra.push((font.clone(), aliased));
                }
            }
        }
        for (font, info) in extra {
            fonts.push(font);
            infos.push(info);
        }
        Shared {
            library: Arc::new(LazyHash::new(Library::default())),
            book: Arc::new(LazyHash::new(FontBook::from_infos(infos))),
            fonts: Arc::new(fonts),
        }
    }
}

/// The id of a file of the project, by its name; a name that is no path is `main.typ`.
pub fn file_id(name: &str) -> FileId {
    let path = VirtualPath::new(name)
        .or_else(|_| VirtualPath::new("main.typ"))
        .expect("main.typ is a path");
    RootedPath::new(VirtualRoot::Project, path).intern()
}

/// The reader's clock.
#[derive(Clone, Copy, Default)]
pub struct Now {
    /// Seconds since 1970 in UTC.
    pub seconds: i64,
    /// How many seconds the reader's own time is ahead of UTC.
    pub ahead: i64,
}

impl Now {
    fn date(self, offset: Option<Duration>) -> Option<Datetime> {
        let ahead = offset.map_or(self.ahead, |offset| offset.seconds() as i64);
        let date = OffsetDateTime::from_unix_timestamp(self.seconds.checked_add(ahead)?).ok()?.date();
        Datetime::from_ymd(date.year(), date.month().into(), date.day())
    }

    /// Whether no time zone has begun another day since: they are whole quarters of an hour apart.
    pub fn same_dates(self, other: Now) -> bool {
        self.ahead == other.ahead && self.seconds.div_euclid(900) == other.seconds.div_euclid(900)
    }
}

pub struct PlaygroundWorld {
    shared: Shared,
    pub now: Now,
    main: FileId,
    sources: HashMap<FileId, Source>,
}

impl PlaygroundWorld {
    /// `main` is the document; `extra` are the files beside it that `#import` and `#include` reach.
    pub fn new(shared: Shared, now: Now, main: Source, extra: Vec<Source>) -> PlaygroundWorld {
        let id = main.id();
        let mut sources: HashMap<FileId, Source> =
            extra.into_iter().map(|s| (s.id(), s)).collect();
        sources.insert(id, main);
        PlaygroundWorld { shared, now, main: id, sources }
    }

    /// The document.
    pub fn main_source(&self) -> Source {
        self.sources[&self.main].clone()
    }

    fn find(&self, id: FileId) -> FileResult<&Source> {
        self.sources.get(&id).ok_or_else(|| match id.root() {
            VirtualRoot::Package(_) => FileError::Package(PackageError::Other(Some(
                "a playground has no packages, neither Typst Universe's nor local ones".into(),
            ))),
            _ => FileError::NotFound(id.vpath().get_without_slash().into()),
        })
    }
}

impl World for PlaygroundWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.shared.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &self.shared.book
    }

    fn main(&self) -> FileId {
        self.main
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        self.find(id).cloned()
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.find(id).map(|s| Bytes::from_string(s.text().to_string()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.shared.fonts.get(index).cloned()
    }

    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        self.now.date(offset)
    }
}

impl IdeWorld for PlaygroundWorld {
    fn upcast(&self) -> &dyn World {
        self
    }

    fn files(&self) -> Vec<FileId> {
        self.sources.keys().copied().collect()
    }
}
