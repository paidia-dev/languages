/// Exchanges the states of two qubits.
operation Exchange(a : Qubit, b : Qubit) : Unit is Adj {
    CNOT(a, b);
    CNOT(b, a);
    CNOT(a, b);
}

operation Main() : (Result, Result) {
    use (a, b) = (Qubit(), Qubit());
    X(a);
    Exchange(a, b);
    (MResetZ(a), MResetZ(b))
}
