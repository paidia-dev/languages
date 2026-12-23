//! wasm-tools' printer for one module: the text, each line after the offset in the module of what it
//! says and a tab. The page writes the module at `room(length)`, calls `print`, which gives the
//! length of the text, and reads that at `text`.

use std::{cell::RefCell, fmt::Write};

thread_local! {
    static MODULE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static TEXT: RefCell<String> = const { RefCell::new(String::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn room(length: usize) -> *mut u8 {
    MODULE.with_borrow_mut(|module| {
        module.resize(length, 0);
        module.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn print() -> usize {
    let mut storage = String::new();
    let mut text = String::new();
    MODULE.with_borrow(|module| {
        let mut config = wasmprinter::Config::new();
        match config.offsets_and_lines(module, &mut storage) {
            Ok(lines) => {
                for (offset, line) in lines {
                    let offset = offset.map(|at| at.to_string()).unwrap_or_default();
                    let _ = writeln!(text, "{offset}\t{}", line.trim_end());
                }
            }
            Err(error) => text = format!("\t{error}"),
        }
    });
    TEXT.with_borrow_mut(|kept| {
        *kept = text;
        kept.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn text() -> *const u8 {
    TEXT.with_borrow(|text| text.as_ptr())
}
