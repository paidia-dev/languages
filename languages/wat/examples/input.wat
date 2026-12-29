;; How far does a car roll while it brakes? Twice as fast is four times
;; as far. Two ways to write it: point at an instruction for its type.
;; The arguments name a function and a speed, as in folded 50.
(module
  ;; Folded: what an instruction takes stands inside its parentheses.
  (func $folded (export "folded") (param $km_h f64) (result f64)
    (f64.div
      (call $square (f64.div (local.get $km_h) (f64.const 3.6)))
      (f64.const 16))) ;; twice the 8 m/s² of good brakes

  ;; Flat: each instruction takes what it needs from the stack.
  (func $flat (export "flat") (param $km_h f64) (result f64)
    local.get $km_h
    f64.const 3.6
    f64.div
    call $square
    f64.const 16
    f64.div)

  (func $square (param $x f64) (result f64)
    (f64.mul (local.get $x) (local.get $x)))

  (func (export "main") (result f64 f64)
    (call $folded (f64.const 50))
    (call $flat (f64.const 100))))
