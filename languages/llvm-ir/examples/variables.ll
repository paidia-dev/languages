; RUN: opt -S -passes='mem2reg'
;
; What clang makes of this C, before any optimization: each
; variable has a place in memory. See what the passes leave.
;
;   int sum(int n) {
;     int total = 0;
;     for (int i = 1; i <= n; i++)
;       if (i % 3 != 0) total += i;
;     return total;
;   }

define i32 @sum(i32 %n) {
entry:
  %total = alloca i32
  %i = alloca i32
  store i32 0, ptr %total
  store i32 1, ptr %i
  br label %condition

condition:
  %i.1 = load i32, ptr %i
  %go = icmp sle i32 %i.1, %n
  br i1 %go, label %body, label %end

body:
  %i.2 = load i32, ptr %i
  %rest = srem i32 %i.2, 3
  %other = icmp ne i32 %rest, 0
  br i1 %other, label %then, label %next

then:
  %i.3 = load i32, ptr %i
  %total.1 = load i32, ptr %total
  %total.2 = add nsw i32 %total.1, %i.3
  store i32 %total.2, ptr %total
  br label %next

next:
  %i.4 = load i32, ptr %i
  %i.5 = add nsw i32 %i.4, 1
  store i32 %i.5, ptr %i
  br label %condition

end:
  %result = load i32, ptr %total
  ret i32 %result
}

@format = constant [13 x i8] c"sum(10): %d\0A\00"
declare i32 @printf(ptr, ...)

define i32 @main() {
  %s = call i32 @sum(i32 10)
  call i32 (ptr, ...) @printf(ptr @format, i32 %s)
  ret i32 0
}
