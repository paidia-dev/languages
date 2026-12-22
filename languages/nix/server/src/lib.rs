//! nil, the language server for Nix, for a worker: its analysis and its own request handlers,
//! called one message at a time. nil's `server.rs` and its main loop, which want an asynchronous
//! runtime, a file system and a `nix` to run, are left out; the modules below are nil's files as they
//! are.
//!
//! The worker writes a message at `reserve(length)` and calls `answer()`, which gives the address
//! of the answer; `length()` is how long that is. Both are JSON:
//!
//!     {"method": "initialize", "params": …}                      nil's capabilities
//!     {"method": "document", "params": {"uri": …, "text": …}}    the document's diagnostics
//!     {"method": "textDocument/hover", "params": …}              any other request of LSP
//!
//! An answer is `{"result": …}` or `{"error": …}`. A panic is a trap: the worker ends.

#[path = "../../nil/crates/nil/src/capabilities.rs"]
mod capabilities;
#[path = "../../nil/crates/nil/src/config.rs"]
mod config;
#[path = "../../nil/crates/nil/src/convert.rs"]
mod convert;
#[path = "../../nil/crates/nil/src/handler.rs"]
mod handler;
#[path = "../../nil/crates/nil/src/semantic_tokens.rs"]
mod semantic_tokens;
#[path = "../../nil/crates/nil/src/vfs.rs"]
mod vfs;

use anyhow::{bail, Result};
use config::Config;
use ide::{Analysis, AnalysisHost, VfsPath};
use lsp_types::request::{self as req, Request};
use lsp_types::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::sync::{Arc, RwLock};
pub(crate) use vfs::{LineMap, Vfs};

/// As in nil's `lib.rs`. Every document of a page is a virtual one.
pub(crate) trait UrlExt: Sized {
    fn to_vfs_path(&self) -> VfsPath;
    fn from_vfs_path(path: &VfsPath) -> Self;
}

impl UrlExt for Url {
    fn to_vfs_path(&self) -> VfsPath {
        VfsPath::Virtual(self.as_str().to_owned())
    }

    fn from_vfs_path(path: &VfsPath) -> Self {
        match path {
            VfsPath::Path(path) => Url::from_file_path(path).expect("an absolute path"),
            VfsPath::Virtual(uri) => uri.parse().expect("a URI"),
        }
    }
}

/// As in nil's `server.rs`: what a handler answers from.
pub struct StateSnapshot {
    pub(crate) analysis: Analysis,
    vfs: Arc<RwLock<Vfs>>,
    pub(crate) config: Arc<Config>,
}

impl StateSnapshot {
    pub(crate) fn vfs(&self) -> impl std::ops::Deref<Target = Vfs> + '_ {
        self.vfs.read().unwrap()
    }
}

struct Server {
    host: AnalysisHost,
    vfs: Arc<RwLock<Vfs>>,
    config: Arc<Config>,
}

#[derive(Deserialize)]
struct Message {
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Deserialize)]
struct Document {
    uri: Url,
    text: String,
}

impl Server {
    fn new() -> Self {
        Self {
            host: AnalysisHost::new(),
            vfs: Arc::new(RwLock::new(Vfs::new())),
            config: Arc::new(Config::new("/".into())),
        }
    }

    fn snapshot(&self) -> StateSnapshot {
        StateSnapshot {
            analysis: self.host.snapshot(),
            vfs: Arc::clone(&self.vfs),
            config: Arc::clone(&self.config),
        }
    }

    /// nil's diagnostics of a document with this text.
    fn document(&mut self, Document { uri, text }: Document) -> Result<Value> {
        let (file, change) = {
            let mut vfs = self.vfs.write().unwrap();
            let file = vfs.set_path_content(uri.to_vfs_path(), text);
            (file, vfs.take_change())
        };
        self.host.apply_change(change);
        let snapshot = self.snapshot();
        let diagnostics = snapshot.analysis.diagnostics(file)?;
        let line_map = snapshot.vfs().line_map_for_file(file);
        Ok(serde_json::to_value(convert::to_diagnostics(
            &uri,
            file,
            &line_map,
            &diagnostics,
        ))?)
    }

    fn answer(&mut self, message: Message) -> Result<Value> {
        let Message { method, params } = message;
        macro_rules! handle {
            ($($request:ty => $handler:path),* $(,)?) => {
                match method.as_str() {
                    "initialize" => Ok(serde_json::to_value(
                        capabilities::negotiate_capabilities(&serde_json::from_value(params)?).0,
                    )?),
                    "document" => self.document(serde_json::from_value(params)?),
                    $(<$request as Request>::METHOD => {
                        let params: <$request as Request>::Params = serde_json::from_value(params)?;
                        let result: <$request as Request>::Result =
                            $handler(self.snapshot(), params)?;
                        Ok(serde_json::to_value(result)?)
                    })*
                    _ => bail!("Unhandled method {method}"),
                }
            };
        }
        // nil's own table (`Server::new_router`), without the formatter, which is another module
        // of the package, and nil's extensions of LSP.
        handle! {
            req::GotoDefinition => handler::goto_definition,
            req::References => handler::references,
            req::Completion => handler::completion,
            req::SelectionRangeRequest => handler::selection_range,
            req::PrepareRenameRequest => handler::prepare_rename,
            req::Rename => handler::rename,
            req::SemanticTokensFullRequest => handler::semantic_token_full,
            req::SemanticTokensRangeRequest => handler::semantic_token_range,
            req::HoverRequest => handler::hover,
            req::DocumentSymbolRequest => handler::document_symbol,
            req::DocumentLinkRequest => handler::document_links,
            req::DocumentLinkResolve => handler::document_link_resolve,
            req::CodeActionRequest => handler::code_action,
            req::DocumentHighlightRequest => handler::document_highlight,
            req::InlayHintRequest => handler::inlay_hints,
        }
    }
}

thread_local! {
    static SERVER: RefCell<Server> = RefCell::new(Server::new());
    /// The message, then its answer.
    static TEXT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(length: usize) -> *mut u8 {
    TEXT.with_borrow_mut(|text| {
        text.clear();
        text.resize(length, 0);
        text.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn answer() -> *const u8 {
    let message = TEXT.with_borrow_mut(std::mem::take);
    let answered = serde_json::from_slice(&message)
        .map_err(anyhow::Error::from)
        .and_then(|message| SERVER.with_borrow_mut(|server| server.answer(message)));
    let answer = match answered {
        Ok(result) => json!({ "result": result }),
        Err(error) => json!({ "error": format!("{error:#}") }),
    };
    TEXT.with_borrow_mut(|text| {
        *text = answer.to_string().into_bytes();
        text.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn length() -> usize {
    TEXT.with_borrow(Vec::len)
}
