; The squares of 1 to 5. A value has one definition, so the
; loop's counter is a new value in each round: `phi` takes
; the one of the block that control came from.

@format = constant [15 x i8] c"%d squared: %d\00"
@empty = constant [1 x i8] c"\00"

declare i32 @printf(ptr, ...)
declare i32 @puts(ptr)

define i32 @square(i32 %n) {
  %result = mul nsw i32 %n, %n
  ret i32 %result
}

define i32 @main() {
entry:
  br label %loop

loop:
  %n = phi i32 [ 1, %entry ], [ %next, %loop ]
  %s = call i32 @square(i32 %n)
  call i32 (ptr, ...) @printf(ptr @format, i32 %n, i32 %s)
  call i32 @puts(ptr @empty)
  %next = add nsw i32 %n, 1
  %more = icmp sle i32 %next, 5
  br i1 %more, label %loop, label %done

done:
  ret i32 0
}
