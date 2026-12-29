\ How long are 10 000 seconds? /MOD takes two numbers from the stack,
\ and leaves the rest and the quotient. The next word goes on there.
: .HOURS ( seconds -- )
  60 /MOD       \ seconds minutes
  60 /MOD       \ seconds minutes hours
  . ." h "  . ." min "  . ." s"  CR ;

10000 .HOURS
86399 .HOURS

\ What is left when the program ends is shown below its output.
10000 60 /MOD 60 /MOD
