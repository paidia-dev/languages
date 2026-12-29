OPENQASM 3;
include "stdgates.inc";

// Grover's search: finds 101 among the eight numbers of three bits.
gate mark a, b, c {
  x b;
  ctrl(2) @ z a, b, c;
  x b;
}

// Turns each amplitude over their mean, so that the marked one grows.
gate spread a, b, c {
  h a; h b; h c;
  x a; x b; x c;
  ctrl(2) @ z a, b, c;
  x a; x b; x c;
  h a; h b; h c;
}

qubit[3] q;
h q;
for int turn in [1:2] {
  mark q[0], q[1], q[2];
  spread q[0], q[1], q[2];
}
bit[3] c = measure q;
