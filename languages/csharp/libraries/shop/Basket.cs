namespace Shop;

/// <summary>What a customer buys.</summary>
public sealed class Basket
{
    public List<Line> Lines { get; } = [];

    /// <summary>The price of all lines together.</summary>
    public decimal Total => Lines.Sum(line => line.Price * line.Count);

    /// <summary>Adds a line, or raises the count of the one there is.</summary>
    public Basket Add(string name, decimal price)
    {
        int at = Lines.FindIndex(line => line.Name == name);
        if (at < 0) Lines.Add(new(name, price, 1));
        else Lines[at] = Lines[at] with { Count = Lines[at].Count + 1 };
        return this;
    }
}
