OPENQASM 3;
include "stdgates.inc";

// The state of one qubit moves to another. Only two bits go between them.
qubit message;
qubit alice;
qubit bob;

ry(pi / 3) message;   // 1 in a quarter of all measurements

h alice;              // Alice and Bob share a Bell pair
cx alice, bob;

cx message, alice;    // Alice measures both of hers
h message;
bit m = measure message;
bit a = measure alice;

if (a) { x bob; }     // Bob mends his by what she tells him
if (m) { z bob; }

output bit result;
result = measure bob;
