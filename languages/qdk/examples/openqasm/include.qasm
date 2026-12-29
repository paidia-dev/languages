OPENQASM 3;

// The standard gates come from a file, and this program does not name it.
qubit q;
h q;
bit c = measure q;
