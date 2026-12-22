module Shop.Basket

/// The price of all lines together.
let total lines = lines |> List.sumBy _.Price
