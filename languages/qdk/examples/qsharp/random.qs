import Std.Convert.ResultArrayAsInt;

/// A number from 0 to 5, each with the same chance, as a die gives one.
operation Main() : Int {
    mutable number = 0;
    repeat {
        use qubits = Qubit[3];
        ApplyToEach(H, qubits);
        set number = ResultArrayAsInt(MResetEachZ(qubits));
    } until number < 6;
    number
}
