// Records and pipelines. Open Types to see what the compiler infers.
type Book = { Title: string; Year: int; Rating: float }

let books =
    [ { Title = "Small Gods"; Year = 1992; Rating = 4.3 }
      { Title = "Mort"; Year = 1987; Rating = 4.2 }
      { Title = "Going Postal"; Year = 2004; Rating = 4.4 }
      { Title = "Guards! Guards!"; Year = 1989; Rating = 4.3 } ]

let decade book = book.Year / 10 * 10

let average ratings = List.sum ratings / float (List.length ratings)

books
|> List.groupBy decade
|> List.sortBy fst
|> List.iter (fun (decade, books) ->
    let rating = books |> List.map _.Rating |> average
    printfn $"{decade}s: %.2f{rating}"

    for book in books |> List.sortBy _.Year do
        printfn "  %d  %s" book.Year book.Title)

printfn "%A" (List.maxBy _.Rating books)
