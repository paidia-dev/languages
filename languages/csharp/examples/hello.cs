// Records, a LINQ query and string interpolation.
Book[] books =
[
    new("Small Gods", 1992, 4.3),
    new("Mort", 1987, 4.2),
    new("Going Postal", 2004, 4.4),
    new("Guards! Guards!", 1989, 4.3),
];

var byDecade =
    from book in books
    orderby book.Year
    group book by book.Year / 10 * 10;

foreach (var decade in byDecade)
{
    Console.WriteLine($"{decade.Key}s");
    foreach (var (title, year, rating) in decade)
        Console.WriteLine($"  {year}  {title,-16} {rating:F1}");
}

var best = books.MaxBy(book => book.Rating)!;
Console.WriteLine($"Best: {best}");
Console.WriteLine($"Next year: {best with { Year = best.Year + 1 }}");

record Book(string Title, int Year, double Rating);
