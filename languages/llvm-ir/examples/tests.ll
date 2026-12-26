; The sum of a table of numbers, in memory.

@table = global [4 x i32] [i32 3, i32 1, i32 4, i32 1]
@total = global i32 0
@format = constant [8 x i8] c"sum %d\0A\00"
declare i32 @printf(ptr, ...)

define i32 @sum(ptr %from, i32 %count) {
entry:
  br label %condition

condition:
  %i = phi i32 [ 0, %entry ], [ %i.next, %body ]
  %sum = phi i32 [ 0, %entry ], [ %sum.next, %body ]
  %go = icmp slt i32 %i, %count
  br i1 %go, label %body, label %end

body:
  %at = getelementptr i32, ptr %from, i32 %i
  %value = load i32, ptr %at
  %sum.next = add i32 %sum, %value
  %i.next = add i32 %i, 1
  br label %condition

end:
  ret i32 %sum
}

define i32 @main() {
  %sum = call i32 @sum(ptr @table, i32 4)
  store i32 %sum, ptr @total
  call i32 (ptr, ...) @printf(ptr @format, i32 %sum)
  ret i32 0
}
