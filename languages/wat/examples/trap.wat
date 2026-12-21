;; A division by zero stops the module: a trap, at its instruction.
(module
  (import "console" "log" (func $log (param i32 f32)))

  ;; What each of some people gets, and the share of the whole.
  (func $divide (param $total i32) (param $people i32)
    (call $log
      (i32.div_s (local.get $total) (local.get $people))
      (f32.div (f32.const 1) (f32.convert_i32_s (local.get $people)))))

  (func (export "main")
    (call $divide (i32.const 12) (i32.const 3))
    ;; Floating point divides by zero (1 / 0 is infinity); integers do not.
    (call $divide (i32.const 12) (i32.const 0))))
