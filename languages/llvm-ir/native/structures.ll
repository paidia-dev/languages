; What a front end leaves to the data layout: a structure by value, one returned, an alias, alignment,
; a constant address inside a variable, a table of functions.
%big = type { i64, ptr, [3 x i32], double }
@name = constant [3 x i8] c"ok\00"
@one = global %big { i64 -5, ptr @name, [3 x i32] [i32 1, i32 2, i32 3], double 1.25 }, align 64
@again = alias %big, ptr @one
@table = constant [2 x ptr] [ptr @show, ptr getelementptr inbounds (i8, ptr @one, i64 8)]
@f = constant [25 x i8] c"%ld %s %d %g %d\0A\00\00\00\00\00\00\00\00\00"
declare i32 @printf(ptr, ...)
define void @show(ptr byval(%big) align 32 %b) {
  %n = load i64, ptr %b
  %p = getelementptr %big, ptr %b, i32 0, i32 1
  %s = load ptr, ptr %p
  %q = getelementptr %big, ptr %b, i64 0, i32 2, i64 2
  %i = load i32, ptr %q
  %d = getelementptr %big, ptr %b, i32 0, i32 3
  %g = load double, ptr %d
  %a = ptrtoint ptr %b to i64
  %m = and i64 %a, 31
  %k = trunc i64 %m to i32
  store i64 99, ptr %b
  call i32 (ptr, ...) @printf(ptr @f, i64 %n, ptr %s, i32 %i, double %g, i32 %k)
  ret void
}
define void @make(ptr sret(%big) align 8 %out) {
  %v = load %big, ptr @again
  store %big %v, ptr %out
  ret void
}
define i32 @main() {
  %c = alloca %big, align 32
  call void @make(ptr sret(%big) align 8 %c)
  %fn = load ptr, ptr @table
  call void %fn(ptr byval(%big) align 32 %c)
  call void %fn(ptr byval(%big) align 32 %c)
  %at = load ptr, ptr getelementptr ([2 x ptr], ptr @table, i64 0, i64 1)
  %text = load ptr, ptr %at
  %first = load i8, ptr %text
  %code = zext i8 %first to i32
  ret i32 %code
}
