; LLVM's verifier refuses this module: on the way over
; %other, no value of the name %half was ever computed.

define i32 @half_if_even(i32 %n) {
entry:
  %bit = and i32 %n, 1
  %even = icmp eq i32 %bit, 0
  br i1 %even, label %then, label %other

then:
  %half = sdiv exact i32 %n, 2
  br label %end

other:
  br label %end

end:
  ; %result = phi i32 [ %half, %then ], [ %n, %other ]
  ret i32 %half
}
