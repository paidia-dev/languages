<?php
// After a warning the program goes on; an exception that nothing catches ends it.
function average(array $numbers): float
{
    if ($numbers === []) {
        throw new InvalidArgumentException('no numbers');
    }
    return array_sum($numbers) / count($numbers);
}

echo average([1, 2, 6]), "\n";
echo $missing, "after the warning\n";
echo average([]);
