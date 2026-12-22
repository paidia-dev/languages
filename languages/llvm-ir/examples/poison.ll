; Is a number always less than itself plus one? `nsw` promises
; LLVM that the sum fits. For the largest i32 it does not: the
; result is poison, and a branch on poison is undefined
; behaviour. The interpreter sees it.
;
; The compiled program says no, and ends with status 1. With
; optimization it says yes: LLVM trusts the promise.

@yes = constant [23 x i8] c"yes: it is always less\00"
@no = constant [28 x i8] c"no: the sum became negative\00"

declare i32 @puts(ptr)

define i1 @less(i32 %n) {
  %sum = add nsw i32 %n, 1
  %result = icmp slt i32 %n, %sum
  ret i1 %result
}

define i32 @main() {
  %answer = call i1 @less(i32 2147483647)
  br i1 %answer, label %always, label %wrapped

always:
  call i32 @puts(ptr @yes)
  ret i32 0

wrapped:
  call i32 @puts(ptr @no)
  ret i32 1
}
