; A robot notes each heading on a list. The last one stands in
; front, so the list leads it back: 180 degrees the other way.
; `getelementptr` computes the address of a member; only
; `load` and `store` go to memory.

%step = type { i32, ptr }

@format = constant [24 x i8] c"Go towards %d degrees.\0A\00"
@home = constant [11 x i8] c"Home again\00"

declare ptr @malloc(i64)
declare void @free(ptr)
declare i32 @printf(ptr, ...)
declare i32 @puts(ptr)

; Puts a heading in front of the list.
define ptr @note(ptr %list, i32 %heading) {
  ; The size of a step is the address after one at null.
  %after = getelementptr %step, ptr null, i32 1
  %size = ptrtoint ptr %after to i64
  %new = call ptr @malloc(i64 %size)
  store i32 %heading, ptr %new
  %next = getelementptr inbounds %step, ptr %new, i32 0, i32 1
  store ptr %list, ptr %next
  ret ptr %new
}

define i32 @main() {
entry:
  %one = call ptr @note(ptr null, i32 0)
  %two = call ptr @note(ptr %one, i32 90)
  %three = call ptr @note(ptr %two, i32 135)
  br label %loop

loop:
  %list = phi ptr [ %three, %entry ], [ %rest, %body ]
  %stop = icmp eq ptr %list, null
  br i1 %stop, label %done, label %body

body:
  %heading = load i32, ptr %list
  %turned = add i32 %heading, 180
  %back = urem i32 %turned, 360
  call i32 (ptr, ...) @printf(ptr @format, i32 %back)
  %next = getelementptr inbounds %step, ptr %list, i32 0, i32 1
  %rest = load ptr, ptr %next
  call void @free(ptr %list)
  br label %loop

done:
  call i32 @puts(ptr @home)
  ret i32 0
}
