; Counts the lines of the input, and says so to the first
; argument.

@format = constant [23 x i8] c"%s, that is %d lines.\0A\00"
@nobody = constant [7 x i8] c"Nobody\00"

declare i32 @getchar()
declare i32 @printf(ptr, ...)

define i32 @main(i32 %argc, ptr %argv) {
entry:
  %named = icmp sgt i32 %argc, 1
  br i1 %named, label %name, label %read

name:
  %place = getelementptr ptr, ptr %argv, i32 1
  %argument = load ptr, ptr %place
  br label %read

read:
  %who = phi ptr [ @nobody, %entry ], [ %argument, %name ], [ %who, %count ]
  %lines = phi i32 [ 0, %entry ], [ 0, %name ], [ %sum, %count ]
  %c = call i32 @getchar()
  %end = icmp eq i32 %c, -1
  br i1 %end, label %done, label %count

count:
  %newline = icmp eq i32 %c, 10
  %one = zext i1 %newline to i32
  %sum = add i32 %lines, %one
  br label %read

done:
  call i32 (ptr, ...) @printf(ptr @format, ptr %who, i32 %lines)
  ret i32 0
}
