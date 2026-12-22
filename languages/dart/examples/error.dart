class Account {
  int balance = 0;

  void withdraw(int amount) {
    if (amount > balance) {
      throw StateError('Only $balance left, not $amount');
    }
    balance -= amount;
  }
}

void main() {
  final account = Account()..balance = 50;
  for (final amount in [20, 40]) {
    account.withdraw(amount);
    print('Took $amount');
  }
}
