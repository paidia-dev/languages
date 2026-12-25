//! Why the module stops. In WebAssembly a panic and an allocation that fails both end as
//! `RuntimeError: unreachable`; here each throws an error with the reason, which nothing catches:
//! the host then starts another worker.

/// Lets each panic from now on throw its reason.
pub fn watch() {
    #[cfg(target_arch = "wasm32")]
    std::panic::set_hook(Box::new(|info| {
        let reason = info.payload_as_str().unwrap_or("a panic");
        // What a list longer than any memory could hold ends with.
        if reason == "capacity overflow" {
            wasm_bindgen::throw_str(wasm::FULL);
        }
        wasm_bindgen::throw_str(&format!("Typst stopped: {reason}"));
    }));
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::alloc::{GlobalAlloc, Layout, System};

    pub const FULL: &str = "out of memory: the document needs more than there is";

    /// The system's allocator, which says so when the memory is full.
    struct Memory;

    fn full(memory: *mut u8) -> *mut u8 {
        if memory.is_null() {
            wasm_bindgen::throw_str(FULL);
        }
        memory
    }

    // SAFETY: every call goes to the system's allocator as it came.
    unsafe impl GlobalAlloc for Memory {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            full(unsafe { System.alloc(layout) })
        }
        unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
            full(unsafe { System.alloc_zeroed(layout) })
        }
        unsafe fn realloc(&self, old: *mut u8, layout: Layout, size: usize) -> *mut u8 {
            full(unsafe { System.realloc(old, layout, size) })
        }
        unsafe fn dealloc(&self, old: *mut u8, layout: Layout) {
            unsafe { System.dealloc(old, layout) }
        }
    }

    #[global_allocator]
    static MEMORY: Memory = Memory;
}
