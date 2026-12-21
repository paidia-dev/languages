<?php
// Arrays and the pipe operator: the most frequent words of a text.
$text = 'the cat and the dog and the bird';

$counts = $text
    |> (fn(string $t): array => explode(' ', $t))
    |> array_count_values(...);
arsort($counts);

foreach (array_slice($counts, 0, 2) as $word => $count) {
    echo str_pad($word, 5), str_repeat('*', $count), "\n";
}

// A generator makes its values one at a time.
function squares(int $limit): Generator
{
    for ($i = 1; $i <= $limit; $i++) {
        yield $i => $i ** 2;
    }
}

foreach (squares(4) as $n => $square) {
    echo "$n squared is $square\n";
}
