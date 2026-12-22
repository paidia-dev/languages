; Functions declared without what they take, as C's old `int puts();' is, and called with it: each
; call has the types of its values, or none.
@hi = constant [3 x i8] c"hi\00"
@number = constant [5 x i8] c"42 7\00"
@two = constant [6 x i8] c"%d %d\00"
@all = constant [15 x i8] c"%d %d %d %.1f\0A\00"

declare i32 @puts(...)
declare i32 @atoi(...)
declare ptr @malloc(...)
declare i32 @printf(...)
declare i32 @sscanf(...)
declare i64 @strlen()
declare void @exit(...)

define i32 @minus(i32 %a, i32 %b) {
  %d = sub i32 %a, %b
  ret i32 %d
}

define i32 @main() {
  %line = call i32 (ptr, ...) @puts(ptr @hi)
  %again = call i32 (...) @puts(ptr @number)
  %n = call i32 (ptr, ...) @atoi(ptr @number)
  %places = call ptr (i64, ...) @malloc(i64 8)
  %second = getelementptr i32, ptr %places, i64 1
  %found = call i32 (...) @sscanf(ptr @number, ptr @two, ptr %places, ptr %second)
  %a = load i32, ptr %places
  %b = load i32, ptr %second
  %d = call i32 (...) @minus(i32 %a, i32 %b)
  %written = call i32 (ptr, i32, i32, ...) @printf(ptr @all, i32 %n, i32 %found, i32 %d, double 2.5)
  %length = call i64 (ptr) @strlen(ptr @all)
  %status = trunc i64 %length to i32
  call void (i32, ...) @exit(i32 %status)
  unreachable
}
