;; A maze from coin tosses: each one draws ╱ or ╲. Change the seed.
(module
  (import "console" "write" (func $write (param i32 i32)))
  (memory (export "memory") 1)
  (data (i32.const 102) "\n") ;; after the 34 signs of a row
  (global $seed (mut i32) (i32.const 2027))

  ;; Makes the next random number. Its first bit is the coin.
  (func $toss (result i32)
    (global.set $seed
      (i32.add (i32.const 12345)
        (i32.mul (global.get $seed) (i32.const 1103515245))))
    (i32.shr_u (global.get $seed) (i32.const 31)))

  (func (export "main")
    (local $row i32) (local $at i32)
    (loop $rows
      (local.set $at (i32.const 0))
      (loop $signs
        ;; In UTF-8, ╱ is the bytes E2 95 B1, and ╲ is E2 95 B2.
        (i32.store16 (local.get $at) (i32.const 0x95E2))
        (i32.store8 offset=2 (local.get $at)
          (i32.add (i32.const 0xB1) (call $toss)))
        (local.set $at (i32.add (local.get $at) (i32.const 3)))
        (br_if $signs (i32.lt_u (local.get $at) (i32.const 102))))
      (call $write (i32.const 0) (i32.const 103))
      (local.set $row (i32.add (local.get $row) (i32.const 1)))
      (br_if $rows (i32.lt_u (local.get $row) (i32.const 14))))))
