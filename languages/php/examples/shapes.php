<?php
// Classes, an enum, a match expression and a declared type for everything.
declare(strict_types=1);

enum Unit: string
{
    case Metre = 'm';
    case Foot = 'ft';
}

interface Shape
{
    public function area(): float;
}

final readonly class Circle implements Shape
{
    public function __construct(private float $radius) {}

    public function area(): float
    {
        return M_PI * $this->radius ** 2;
    }
}

final readonly class Rectangle implements Shape
{
    public function __construct(private float $width, private float $height) {}

    public function area(): float
    {
        return $this->width * $this->height;
    }
}

function describe(Shape $shape, Unit $unit): string
{
    $size = match (true) {
        $shape->area() > 10 => 'large',
        default => 'small',
    };
    return sprintf('%s: %.2f %s², %s', $shape::class, $shape->area(), $unit->value, $size);
}

foreach ([new Circle(1.5), new Rectangle(3, 4)] as $shape) {
    echo describe($shape, Unit::Metre), "\n";
}
