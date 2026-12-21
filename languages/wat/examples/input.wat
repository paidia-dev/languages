;; Two ways to say 20!. Hover an instruction to see its type.
;; To call one yourself, give the run its name and argument: recursive 5
(module
  ;; Folded: an instruction's operands stand inside its parentheses.
  (func $recursive (export "recursive") (param $n i64) (result i64)
    (if (result i64) (i64.eqz (local.get $n))
      (then (i64.const 1))
      (else
        (i64.mul
          (local.get $n)
          (call $recursive (i64.sub (local.get $n) (i64.const 1)))))))

  ;; Flat: each instruction takes its operands from the stack.
  (func $loop (export "loop") (param $n i64) (result i64)
    (local $product i64)
    i64.const 1
    local.set $product
    loop $again
      local.get $product
      local.get $n
      i64.mul
      local.set $product
      local.get $n
      i64.const 1
      i64.sub
      local.tee $n
      i64.const 0
      i64.gt_u
      br_if $again
    end
    local.get $product)

  (func (export "main") (result i64 i64)
    (call $recursive (i64.const 20))
    (call $loop (i64.const 20))))
