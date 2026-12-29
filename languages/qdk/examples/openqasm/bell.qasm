OPENQASM 3;
include "stdgates.inc";

// Two qubits that always agree when they are measured.
qubit[2] q;
h q[0];          // 0 and 1 at once
cx q[0], q[1];   // flips q[1] where q[0] is 1
bit[2] c = measure q;
