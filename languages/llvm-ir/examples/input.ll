; Did two words change places on the way? The sum of a line does
; not see it. Fletcher's checksum also adds up the sums. Type a line.

@format = constant [30 x i8] c"sum %3d, sum of the sums %3d\0A\00"

declare i32 @getchar()
declare i32 @printf(ptr, ...)

define i32 @main() {
entry:
  br label %read

read:
  %sum = phi i32 [ 0, %entry ], [ %sum.1, %letter ], [ 0, %say ]
  %sums = phi i32 [ 0, %entry ], [ %sums.1, %letter ], [ 0, %say ]
  %c = call i32 @getchar()
  switch i32 %c, label %letter [
    i32 10, label %line ; the end of a line
    i32 -1, label %line ; the end of the input
  ]

letter:
  %more = add i32 %sum, %c
  %sum.1 = urem i32 %more, 255
  %mores = add i32 %sums, %sum.1
  %sums.1 = urem i32 %mores, 255
  br label %read

line:
  %empty = icmp eq i32 %sum, 0
  br i1 %empty, label %done, label %say

say:
  call i32 (ptr, ...) @printf(ptr @format, i32 %sum, i32 %sums)
  br label %read

done:
  ret i32 0
}
