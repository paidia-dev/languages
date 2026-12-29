//! Stands in for Harper's crate `harper-brill` (harper.nix), which holds trained models: they say which
//! part of speech a word has in its sentence, and what belongs to a noun phrase. Here nothing is known of
//! a sentence, so Harper takes the part of speech that its dictionary has.
use harper_pos_utils::FreqDict;
pub use harper_pos_utils::{Chunker, Tagger, UPOS};

pub fn brill_tagger() -> FreqDict {
    FreqDict::default()
}

pub struct NoPhrases;

impl Chunker for NoPhrases {
    fn chunk_sentence(&self, sentence: &[String], _tags: &[Option<UPOS>]) -> Vec<bool> {
        vec![false; sentence.len()]
    }
}

pub fn burn_chunker() -> NoPhrases {
    NoPhrases
}
