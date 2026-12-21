;; WebAssembly 3.0: a list of structs the engine collects, and a tail call.
(module
  (import "console" "log" (func $log (param i32)))

  (type $list (struct (field $head i32) (field $tail (ref null $list))))

  ;; The list n, n - 1, ..., 1.
  (func $countdown (param $n i32) (result (ref null $list))
    (if (i32.eqz (local.get $n))
      (then (return (ref.null $list))))
    (struct.new $list
      (local.get $n)
      (call $countdown (i32.sub (local.get $n) (i32.const 1)))))

  ;; `return_call` leaves this function first, so a long list needs no stack.
  (func $sum (param $list (ref null $list)) (param $so_far i32) (result i32)
    (if (ref.is_null (local.get $list))
      (then (return (local.get $so_far))))
    (call $log (struct.get $list $head (local.get $list)))
    (return_call $sum
      (struct.get $list $tail (local.get $list))
      (i32.add (local.get $so_far) (struct.get $list $head (local.get $list)))))

  (func (export "main") (result i32)
    (call $sum (call $countdown (i32.const 4)) (i32.const 0))))
