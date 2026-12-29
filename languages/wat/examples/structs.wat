;; How heavy is the train? Each wagon holds the next, and the engine
;; that runs the module collects them when nobody does.
(module
  (import "console" "log" (func $log (param i32)))

  (type $wagon (struct
    (field $tonnes i32)
    (field $next (ref null $wagon))))

  ;; `return_call` leaves this function first: a train may be as long
  ;; as it likes, the stack stays as it is.
  (func $weigh (param $wagon (ref null $wagon)) (param $sum i32) (result i32)
    (if (ref.is_null (local.get $wagon))
      (then (return (local.get $sum))))
    (call $log (struct.get $wagon $tonnes (local.get $wagon)))
    (return_call $weigh
      (struct.get $wagon $next (local.get $wagon))
      (i32.add (local.get $sum)
        (struct.get $wagon $tonnes (local.get $wagon)))))

  (func (export "main") (result i32)
    (call $weigh
      (struct.new $wagon (i32.const 87)
        (struct.new $wagon (i32.const 64)
          (struct.new $wagon (i32.const 28)
            (ref.null $wagon))))
      (i32.const 0))))
