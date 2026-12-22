; What C does not say: vectors, odd widths, `phi` in a circle, aggregates as values.
declare i32 @printf(ptr, ...)
declare i32 @llvm.vector.reduce.add.v4i32(<4 x i32>)
declare { i32, i1 } @llvm.sadd.with.overflow.i32(i32, i32)
declare i32 @llvm.fshl.i32(i32, i32, i32)
@d = constant [4 x i8] c"%d\0A\00"
@four = global <4 x i32> <i32 1, i32 2, i32 3, i32 4>

define i32 @fib(i32 %n) {
entry:
  br label %loop
loop:
  %a = phi i32 [ 0, %entry ], [ %b, %loop ]
  %b = phi i32 [ 1, %entry ], [ %c, %loop ]
  %i = phi i32 [ 0, %entry ], [ %j, %loop ]
  %c = add i32 %a, %b
  %j = add i32 %i, 1
  %more = icmp ult i32 %j, %n
  br i1 %more, label %loop, label %done
done:
  ret i32 %b
}

define { i32, i32 } @divide(i32 %a, i32 %b) {
  %q = udiv i32 %a, %b
  %r = urem i32 %a, %b
  %one = insertvalue { i32, i32 } poison, i32 %q, 0
  %both = insertvalue { i32, i32 } %one, i32 %r, 1
  ret { i32, i32 } %both
}

define i32 @main() {
  %v = load <4 x i32>, ptr @four
  %w = mul <4 x i32> %v, splat (i32 3)
  %turned = shufflevector <4 x i32> %w, <4 x i32> %v, <4 x i32> <i32 3, i32 6, i32 1, i32 4>
  %sum = call i32 @llvm.vector.reduce.add.v4i32(<4 x i32> %turned)
  call i32 (ptr, ...) @printf(ptr @d, i32 %sum)
  %f = call i32 @fib(i32 30)
  call i32 (ptr, ...) @printf(ptr @d, i32 %f)
  %both = call { i32, i32 } @divide(i32 100, i32 7)
  %q = extractvalue { i32, i32 } %both, 0
  %r = extractvalue { i32, i32 } %both, 1
  call i32 (ptr, ...) @printf(ptr @d, i32 %q)
  call i32 (ptr, ...) @printf(ptr @d, i32 %r)
  %o = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 2147483647, i32 %r)
  %over = extractvalue { i32, i1 } %o, 1
  %over.i32 = zext i1 %over to i32
  call i32 (ptr, ...) @printf(ptr @d, i32 %over.i32)
  %narrow = trunc i32 %f to i7
  %wide = sext i7 %narrow to i32
  call i32 (ptr, ...) @printf(ptr @d, i32 %wide)
  %rotated = call i32 @llvm.fshl.i32(i32 %f, i32 %f, i32 9)
  call i32 (ptr, ...) @printf(ptr @d, i32 %rotated)
  switch i32 %q, label %other [ i32 14, label %fourteen
                                i32 15, label %other ]
fourteen:
  %frozen = freeze i32 7
  ret i32 %frozen
other:
  unreachable
}
