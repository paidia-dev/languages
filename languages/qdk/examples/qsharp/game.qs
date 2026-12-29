import Std.Math.PI;
import Std.Random.DrawRandomInt;

/// A game for two who cannot talk. Each is asked 0 or 1 and answers
/// 0 or 1. They win if the answers agree, but when both are asked 1
/// they have to differ. No plan wins more than 75 of 100 games, but
/// two entangled qubits win about 85.
operation Main() : String {
    use (ana, ben) = (Qubit(), Qubit());
    H(ana);
    CNOT(ana, ben);

    let (askedAna, askedBen) = (DrawRandomInt(0, 1), DrawRandomInt(0, 1));
    // Each only turns the own qubit, by what the own question was.
    Ry(askedAna == 1 ? -PI() / 2.0 | 0.0, ana);
    Ry(askedBen == 1 ? PI() / 4.0 | -PI() / 4.0, ben);

    let agree = MResetZ(ana) == MResetZ(ben);
    let bothAskedOne = askedAna == 1 and askedBen == 1;
    agree != bothAskedOne ? "They win" | "They lose"
}
