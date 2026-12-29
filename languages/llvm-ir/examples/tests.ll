; How high does the water come? The highest of a day's tides, in
; centimetres.

@tides = global [4 x i32] [i32 385, i32 112, i32 402, i32 97]
@highest = global i32 0
@format = constant [12 x i8] c"%d cm high\0A\00"
declare i32 @printf(ptr, ...)

define i32 @max(ptr %from, i32 %count) {
entry:
  br label %condition

condition:
  %i = phi i32 [ 0, %entry ], [ %i.next, %body ]
  %max = phi i32 [ 0, %entry ], [ %max.next, %body ]
  %go = icmp slt i32 %i, %count
  br i1 %go, label %body, label %end

body:
  %at = getelementptr i32, ptr %from, i32 %i
  %tide = load i32, ptr %at
  %higher = icmp sgt i32 %tide, %max
  %max.next = select i1 %higher, i32 %tide, i32 %max
  %i.next = add i32 %i, 1
  br label %condition

end:
  ret i32 %max
}

define i32 @main() {
  %max = call i32 @max(ptr @tides, i32 4)
  store i32 %max, ptr @highest
  call i32 (ptr, ...) @printf(ptr @format, i32 %max)
  ret i32 0
}
