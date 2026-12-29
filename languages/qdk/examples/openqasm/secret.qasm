OPENQASM 3;
include "stdgates.inc";

// A box hides four bits. It says only whether an even or an odd number
// of the bits that you ask about are 1. Bit by bit that takes four
// questions. A quantum program asks once, everything at the same time.
const bit[4] secret = "1011";
output bit[4] found;

qubit[4] q;
qubit answer;
x answer;
h answer;
h q;                        // all sixteen questions at once

for int i in [0:3] {        // the box, asked a single time
  if (secret[i]) cx q[i], answer;
}

h q;                        // the wrong answers cancel each other
found = measure q;
