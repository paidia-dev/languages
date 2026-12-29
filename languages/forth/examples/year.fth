\ How long is a planet's year? Kepler: its square is the cube of the
\ distance to the Sun, if the Earth's is 1.
4 SET-PRECISION                 \ the digits F. prints

\ {: names :} gives names to what a word takes from the stack.
: YEAR {: F: distance -- :} ( F: -- years )
  distance 3E F** FSQRT ;

." Mercury " 0.387E YEAR F. CR
." Mars    " 1.524E YEAR F. CR
." Jupiter " 5.203E YEAR F. CR
." Neptune " 30.07E YEAR F. CR

\ Four times as far away, a year has eight of ours. A number with an E
\ is on a stack of its own, which is shown below the output.
4E YEAR
