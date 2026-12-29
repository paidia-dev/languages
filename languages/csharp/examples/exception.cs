// An exception that nothing catches ends the program, with its trace.
// Here one letter is missing. `TryGetValue` asks without risk.
var minutes = new Dictionary<string, int> { ["Harbour"] = 4, ["Museum"] = 9, ["Airport"] = 31 };

Console.WriteLine($"Museum: {Ride("Museum")}");
Console.WriteLine($"Harbor: {Ride("Harbor")}");

string Ride(string stop) => $"{minutes[stop]} minutes by tram";
