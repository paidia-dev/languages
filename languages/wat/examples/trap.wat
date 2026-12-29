;; How fast did you walk? After no time at all, nobody can say.
(module
  (import "console" "log" (func $log (param i32 f32)))

  ;; Kilometres an hour, as a whole number and with a fraction.
  (func $speed (param $km i32) (param $hours i32)
    (call $log
      (i32.div_s (local.get $km) (local.get $hours))
      (f32.div
        (f32.convert_i32_s (local.get $km))
        (f32.convert_i32_s (local.get $hours)))))

  (func (export "main")
    (call $speed (i32.const 13) (i32.const 2))
    ;; With a fraction 13 / 0 is infinite. A whole number has no such
    ;; value: the division stops the module, which is called a trap.
    (call $speed (i32.const 13) (i32.const 0))))
