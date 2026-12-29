import Std.Diagnostics.DumpMachine;

/// Two qubits that always agree when they are measured.
operation Main() : (Result, Result) {
    use (a, b) = (Qubit(), Qubit());
    H(a);          // 0 and 1 at once
    CNOT(a, b);    // flips b where a is 1

    Message("Before the measurement:");
    DumpMachine();
    (MResetZ(a), MResetZ(b))
}
