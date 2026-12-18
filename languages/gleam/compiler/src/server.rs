//! Gleam's own language server (`gleam-language-server`, the release's
//! `language-server` crate) for the language worker, which has no threads.
//!
//! The server is upstream's `LanguageServer` on an in-memory connection
//! (`lsp_server::Connection::memory`). The worker hands it one message at a
//! time (`lsp_handle`) and says when the client has paused (`lsp_pause`):
//! the steps that `run` takes after waiting on the connection, which the patch
//! of modules/languages/_gleam makes public. What the server sends is taken
//! from the connection after each step. The worker answers `initialize` with
//! `lsp_start`'s capabilities, and `shutdown` and `exit` itself.
//!
//! Each document is a project of its own, laid out as `gleam` lays one out on
//! disk: `<root>/gleam.toml`, `<root>/manifest.toml`, the standard library in
//! `<root>/build/packages/gleam_stdlib`, and the document as
//! `<root>/src/main.gleam`, the module the run worker compiles. The project
//! is made from the skeleton `lsp_start` is given when its document first
//! opens, so documents never see each other, as playgrounds do not. It stays
//! after the document closes: the server keeps an engine for it.

use camino::{Utf8Path, Utf8PathBuf};
use gleam_core::{
    Error, Result,
    build::Target,
    error::{FileIoAction, FileIoCause, FileKind},
    io::{FileSystemReader, FileSystemWriter},
    manifest::Manifest,
    paths::ProjectPaths,
};
use gleam_language_server::{
    DownloadDependencies, LanguageServer, LockGuard, Locker, MakeLocker, server_capabilities,
};
use lsp_server::{Connection, Message, Notification};
use std::{cell::RefCell, collections::HashMap};
use wasm_bindgen::prelude::*;

use crate::filesystem::WasmFileSystem;

/// The files of a project but its module, by path below its root.
type Skeleton = HashMap<String, String>;

struct Server {
    server: LanguageServer<'static, WasmFileSystem>,
    /// The client's end of the connection.
    client: &'static Connection,
    files: WasmFileSystem,
    skeleton: Skeleton,
}

thread_local! {
    static SERVER: RefCell<Option<Server>> = const { RefCell::new(None) };
}

/// The dependencies are in place: the manifest says which they are, as for
/// `gleam` once it has downloaded them.
impl DownloadDependencies for WasmFileSystem {
    fn download_dependencies(&self, paths: &ProjectPaths) -> Result<Manifest> {
        let path = paths.manifest();
        let toml = self.read(&path)?;
        toml::from_str(&toml).map_err(|error| Error::FileIo {
            action: FileIoAction::Parse,
            kind: FileKind::File,
            path,
            cause: FileIoCause::Other(error.to_string()),
        })
    }
}

/// Nothing else builds in the worker.
struct Alone;

impl Locker for Alone {
    fn lock_for_build(&self) -> Result<LockGuard> {
        Ok(LockGuard(Box::new(())))
    }
}

impl MakeLocker for WasmFileSystem {
    fn make_locker(&self, _paths: &ProjectPaths, _target: Target) -> Result<Box<dyn Locker>> {
        Ok(Box::new(Alone))
    }
}

/// The project a module belongs to: the directory above its `src`.
fn project_root(path: &Utf8Path) -> Option<&Utf8Path> {
    path.ancestors()
        .find(|p| p.file_name() == Some("src"))
        .and_then(Utf8Path::parent)
}

impl Server {
    /// Before the server sees a document open: its project, and the document
    /// on "disk" too, as an editor's file is, where the server lists the
    /// project's modules.
    fn open(&self, notification: &Notification) -> Result<()> {
        let document = &notification.params["textDocument"];
        let (Some(path), Some(text)) = (
            document["uri"]
                .as_str()
                .and_then(|uri| uri.strip_prefix("file://"))
                .map(Utf8PathBuf::from),
            document["text"].as_str(),
        ) else {
            return Ok(());
        };
        let Some(root) = project_root(&path) else {
            return Ok(());
        };
        if !self.files.is_file(&root.join("gleam.toml")) {
            for (file, content) in &self.skeleton {
                self.files.write(&root.join(file), content)?;
            }
        }
        self.files.write(&path, text)
    }

    /// What the server has sent since the last step, as a JSON array.
    fn sent(&self) -> Result<String, String> {
        let messages: Vec<Message> = self.client.receiver.try_iter().collect();
        serde_json::to_string(&messages).map_err(|e| e.to_string())
    }
}

fn step(f: impl FnOnce(&mut Server) -> Result<()>) -> Result<String, String> {
    SERVER.with(|cell| {
        let mut cell = cell.borrow_mut();
        let server = cell.as_mut().ok_or("the language server has not started")?;
        f(server).map_err(|error| error.pretty_string())?;
        server.sent()
    })
}

/// Starts the server for a client that sent `params` (`initialize`'s, as
/// JSON) and answers its capabilities, as JSON. `skeleton` is a JSON object of
/// the files every project has, by path below its root.
#[wasm_bindgen]
pub fn lsp_start(skeleton: &str, params: &str) -> Result<String, String> {
    let skeleton: Skeleton = serde_json::from_str(skeleton).map_err(|e| e.to_string())?;
    let params = serde_json::from_str(params).map_err(|e| e.to_string())?;
    // The connection lives as long as the worker.
    let (server_end, client) = Connection::memory();
    let server_end: &'static Connection = Box::leak(Box::new(server_end));
    let files = WasmFileSystem::default();
    let server = LanguageServer::initialised(server_end, params, files.clone());
    SERVER.with(|cell| {
        *cell.borrow_mut() = Some(Server {
            server,
            client: Box::leak(Box::new(client)),
            files,
            skeleton,
        })
    });
    serde_json::to_string(&server_capabilities()).map_err(|e| e.to_string())
}

/// Hands the server one message from the client (JSON) and answers what it
/// sent back, a JSON array of messages.
#[wasm_bindgen]
pub fn lsp_handle(message: &str) -> Result<String, String> {
    let message: Message = serde_json::from_str(message).map_err(|e| e.to_string())?;
    step(|s| {
        if let Message::Notification(n) = &message
            && n.method == "textDocument/didOpen"
        {
            s.open(n)?;
        }
        s.server.handle(message)
    })
}

/// The client has sent nothing for a moment: the server compiles what
/// changed. Answers what it sent, as `lsp_handle` does.
#[wasm_bindgen]
pub fn lsp_pause() -> Result<String, String> {
    step(|s| s.server.pause())
}
