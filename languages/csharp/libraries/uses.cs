using Newtonsoft.Json;
using Shop;

var basket = new Basket().Add("tea", 2.5m).Add("cake", 4m).Add("tea", 2.5m);
Console.WriteLine(JsonConvert.SerializeObject(basket));
var back = JsonConvert.DeserializeObject<Line>("""{ "Name": "pie", "Price": 3, "Count": 2 }""");
Console.WriteLine($"{basket.Total} {back}");
