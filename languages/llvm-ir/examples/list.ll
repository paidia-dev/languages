; A linked list on the heap. `getelementptr` computes the
; address of a member; only `load` and `store` go to memory.

%node = type { i32, ptr }

@format = constant [4 x i8] c"%d \00"
@end = constant [5 x i8] c"done\00"

declare ptr @malloc(i64)
declare void @free(ptr)
declare i32 @printf(ptr, ...)
declare i32 @puts(ptr)

; A new first node.
define ptr @push(ptr %list, i32 %value) {
  ; The size of a node is the address after one at null.
  %after = getelementptr %node, ptr null, i32 1
  %size = ptrtoint ptr %after to i64
  %new = call ptr @malloc(i64 %size)
  store i32 %value, ptr %new
  %next = getelementptr inbounds %node, ptr %new, i32 0, i32 1
  store ptr %list, ptr %next
  ret ptr %new
}

define i32 @main() {
entry:
  %one = call ptr @push(ptr null, i32 1)
  %two = call ptr @push(ptr %one, i32 2)
  %three = call ptr @push(ptr %two, i32 3)
  br label %loop

loop:
  %list = phi ptr [ %three, %entry ], [ %rest, %body ]
  %stop = icmp eq ptr %list, null
  br i1 %stop, label %done, label %body

body:
  %value = load i32, ptr %list
  call i32 (ptr, ...) @printf(ptr @format, i32 %value)
  %next = getelementptr inbounds %node, ptr %list, i32 0, i32 1
  %rest = load ptr, ptr %next
  call void @free(ptr %list)
  br label %loop

done:
  call i32 @puts(ptr @end)
  ret i32 0
}
