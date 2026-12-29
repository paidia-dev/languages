/// Some bombs are duds, the others explode when a single photon
/// touches them. Can you find a good one without setting it off?
/// A photon that goes two ways at once finds one in four.
operation Main() : String {
    use (photon, bomb) = (Qubit(), Qubit());
    H(photon);               // the way past the bomb, and the other
    CNOT(photon, bomb);      // it touches a good bomb; not a dud
    let bang = MResetZ(bomb);
    H(photon);               // the ways join: Zero, if nobody looked
    let seen = MResetZ(photon);

    if bang == One { "It went off" }
    elif seen == One { "A good bomb, and whole!" }
    else { "Nobody knows" }
}
