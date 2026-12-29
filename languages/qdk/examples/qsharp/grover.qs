import Std.Arrays.*;
import Std.Convert.IntAsDouble;
import Std.Math.*;

/// Grover's search: finds 101 among the eight numbers of three bits.
operation Main() : Result[] {
    use qubits = Qubit[3];
    ApplyToEachA(H, qubits);
    let turns = Floor(PI() / 4.0 * Sqrt(IntAsDouble(2^Length(qubits))));
    for _ in 1..turns {
        Mark(qubits);
        Spread(qubits);
    }
    MResetEachZ(qubits)
}

/// Changes the sign of 101.
operation Mark(qubits : Qubit[]) : Unit {
    within {
        X(qubits[1]);
    } apply {
        Controlled Z(Most(qubits), Tail(qubits));
    }
}

/// Turns each amplitude over their mean, so that the marked one grows.
operation Spread(qubits : Qubit[]) : Unit {
    within {
        ApplyToEachA(H, qubits);
        ApplyToEachA(X, qubits);
    } apply {
        Controlled Z(Most(qubits), Tail(qubits));
    }
}
