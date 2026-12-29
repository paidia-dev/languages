OPENQASM 3;
include "stdgates.inc";

// Prepare the state of three qubits that is 000 and 111 at once.
qubit[3] q;
h q[0];
for int i in [0:1] {
  cx q[i], q[i + 1];
}
bit[3] c = measure q;
