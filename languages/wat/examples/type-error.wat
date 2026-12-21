;; Each function is checked on its own: two errors, two places.
(module
  (func (export "add") (param $a i32) (param $b i64) (result i32)
    (i32.add (local.get $a) (local.get $b)))

  (func (export "nothing") (result f64)))
