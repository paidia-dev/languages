// What can you cook with what is in the fridge?
string[] fridge = ["eggs", "milk", "flour", "cheese", "onion", "rice"];

Dish[] dishes =
[
    new("Pancakes", ["eggs", "milk", "flour"]),
    new("Onion soup", ["onion", "bread", "cheese"]),
    new("Fried rice", ["rice", "eggs", "peas", "onion"]),
    new("Pizza", ["flour", "yeast", "tomatoes", "cheese"]),
    new("Omelette", ["eggs", "cheese"]),
];

var ideas =
    from dish in dishes
    let missing = dish.Needs.Except(fridge).ToArray()
    orderby missing.Length, dish.Name
    group (dish.Name, missing) by missing.Length;

foreach (var idea in ideas)
{
    Console.WriteLine(idea.Key switch
    {
        0 => "Tonight:",
        1 => "One thing to buy:",
        var n => $"{n} things to buy:",
    });
    foreach (var (name, missing) in idea)
        Console.WriteLine($"  {name,-12}{string.Join(", ", missing)}");
}

var list = dishes.SelectMany(dish => dish.Needs).Except(fridge);
Console.WriteLine($"To cook them all: {string.Join(", ", list)}");

record Dish(string Name, string[] Needs);
