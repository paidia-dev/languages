import Std.Diagnostics.*;

@Test()
operation MovesOne() : Unit {
    use (a, b) = (Qubit(), Qubit());
    X(a);
    Exchange(a, b);
    Fact(CheckZero(a), "the first qubit should be 0 now");
    X(b);
    Fact(CheckZero(b), "the second qubit should be 1 now");
    ResetAll([a, b]);
}

@Test()
operation IsSwap() : Unit {
    let same = CheckOperationsAreEqual(2, qs => Exchange(qs[0], qs[1]), qs => SWAP(qs[0], qs[1]));
    Fact(same, "it differs from SWAP on some state");
}
