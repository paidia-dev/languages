//! Cedar for a page: all that the npm package `@cedar-policy/cedar-wasm` has, and the answers of Cedar's
//! own language server, which has no build for a browser. Its functions are public for such a use.
//!
//! An answer is JSON in LSP's form. Places count characters, as the server does (`languages/columns.ts`).

use cedar_language_server::policy::{
    policy_completions, policy_hover, policy_quickfix_code_actions, validate_policyset,
    PolicyLanguageFeatures,
};
use cedar_language_server::schema::{SchemaInfo, SchemaType};
use serde_json::to_string;
use tower_lsp_server::ls_types::{CodeActionContext, Position, Uri};
use wasm_bindgen::prelude::wasm_bindgen;

pub use cedar_wasm::*;

fn info(schema: Option<String>) -> Option<SchemaInfo> {
    schema.map(|text| SchemaInfo {
        schema_type: SchemaType::CedarSchema,
        text,
    })
}

#[wasm_bindgen]
pub fn hover(text: &str, line: u32, character: u32, schema: Option<String>) -> Option<String> {
    to_string(&policy_hover(Position { line, character }, text, info(schema))?).ok()
}

#[wasm_bindgen]
pub fn completions(text: &str, line: u32, character: u32, schema: Option<String>) -> Option<String> {
    let place = Position { line, character };
    let features = PolicyLanguageFeatures::default();
    to_string(&policy_completions(place, text, info(schema), features)?).ok()
}

/// The fixes of every mistake in the text that has one.
#[wasm_bindgen]
pub fn fixes(uri: &str, text: &str, schema: Option<String>) -> Option<String> {
    let context = CodeActionContext {
        diagnostics: validate_policyset(text, info(schema)).ok()?,
        ..CodeActionContext::default()
    };
    to_string(&policy_quickfix_code_actions(&uri.parse::<Uri>().ok()?, context)?).ok()
}
