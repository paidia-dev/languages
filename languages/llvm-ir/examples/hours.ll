; How many hours does a year have? This adds 365 to itself, 24 times.
; Open Optimized: LLVM saw through the loop, and multiplies.
@text = constant [21 x i8] c"A year has %d hours.\00"
declare i32 @printf(ptr, ...)

define i32 @times(i32 %a, i32 %b) {
start:
  br label %loop
loop:
  %round = phi i32 [ 1, %start ], [ %next, %loop ]
  %sum = phi i32 [ 0, %start ], [ %more, %loop ]
  %more = add i32 %sum, %a
  %next = add i32 %round, 1
  %last = icmp eq i32 %round, %b
  br i1 %last, label %end, label %loop
end:
  ret i32 %more
}

define i32 @main() {
  %hours = call i32 @times(i32 365, i32 24)
  call i32 (ptr, ...) @printf(ptr @text, i32 %hours)
  ret i32 0
}
