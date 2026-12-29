// 000 and 111, each with half the chance
OPENQASM 3;
include "stdgates.inc";
qubit[3] q;
h q[0];
cx q[0], q[1];
cx q[0], q[2];
