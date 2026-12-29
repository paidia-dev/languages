/// A qubit is not 0 or 1 until it is measured: `M(qubit)` gives a result to compare.
operation Main() : Unit {
    use qubit = Qubit();
    H(qubit);
    if qubit == One {
        Message("It is 1");
        X(qubit);
    }
}
