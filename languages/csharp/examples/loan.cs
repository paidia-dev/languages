// A loan, paid back month by month: how much of it goes to the bank?
// `decimal` counts in tens, as money does, so no cent is lost on the way.
decimal loan = 12_000m, rate = 0.06m, monthly = 250m;

decimal left = loan, interest = 0m;
int month = 0;

while (left > 0 && month < 600)
{
    month++;
    decimal cost = Math.Round(left * rate / 12, 2);
    interest += cost;
    left = Math.Max(0, left + cost - monthly);

    if (month % 6 == 0 || left == 0)
    {
        int bar = (int)Math.Ceiling(left / 800);
        Console.WriteLine($"month {month,2} {left,10:N2} {new string('█', bar)}");
    }
}

Console.WriteLine(left > 0
    ? $"\n{monthly:N2} a month never pays it back: the interest alone is more."
    : $"\nInterest: {interest:N2}, {interest / loan:P0} on top");
