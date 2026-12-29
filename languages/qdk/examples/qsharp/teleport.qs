/// The state of `message` moves to `target`. Only two bits go between them.
operation Teleport(message : Qubit, target : Qubit) : Unit {
    use here = Qubit();
    H(here);
    CNOT(here, target);

    CNOT(message, here);
    H(message);
    if MResetZ(here) == One { X(target); }
    if MResetZ(message) == One { Z(target); }
}

operation Main() : Result {
    use (message, target) = (Qubit(), Qubit());
    Ry(Std.Math.PI() / 3.0, message);    // 1 in a quarter of all measurements
    Teleport(message, target);
    MResetZ(target)
}
