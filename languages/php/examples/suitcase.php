<?php
// It is July. What do you pack for Sydney? Not your swimsuit.
declare(strict_types=1);

enum Season: string
{
    case Spring = '🌷 an umbrella';
    case Summer = '🌞 a swimsuit';
    case Autumn = '🍂 a raincoat';
    case Winter = '⛄ a warm coat';

    // South of the equator the seasons are half a year apart from the north's.
    public static function in(int $month, float $latitude): self
    {
        if ($latitude < 0) {
            $month += 6;
        }
        return match (intdiv($month % 12, 3)) {
            0 => self::Winter,
            1 => self::Spring,
            2 => self::Summer,
            3 => self::Autumn,
        };
    }
}

final readonly class City
{
    public function __construct(public string $name, public float $latitude) {}
}

$month = 7;
$cities = [
    new City('Oslo', 59.9),
    new City('Sydney', -33.9),
    new City('Lisbon', 38.7),
    new City('Cape Town', -33.9),
];

foreach ($cities as $city) {
    $season = Season::in($month, $city->latitude);
    printf("%-10s %-7s %s\n", $city->name, $season->name, $season->value);
}
