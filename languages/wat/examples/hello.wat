;; Text in a memory, printed by the host.
(module
  ;; "write" prints the text at an offset, of a length, of the exported memory.
  (import "console" "write" (func $write (param i32 i32)))

  (memory (export "memory") 1)
  (data (i32.const 0) "Hello, WebAssembly!\n")

  (func (export "main")
    (call $write (i32.const 0) (i32.const 20))))
