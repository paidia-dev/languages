<?php
// The pulse of three people. After a warning PHP goes on with nothing in place of
// the value; an exception that nothing catches ends the program.
$beats = ['Ana' => [62, 64, 66], 'Bo' => [71, 75], 'Cy' => []];

function average(array $numbers): float
{
    return array_sum($numbers) / count($numbers);
}

echo 'Ana: ', average($beats['Ana']), "\n";
echo 'Bo: ', $beats['bo'][0], " at first\n";
echo 'Cy: ', average($beats['Cy']), "\n";
