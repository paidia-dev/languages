<?php
// Two recipes, one shopping list: each line of the input is an amount and a thing.
// An argument is how many times you cook it all, such as 2.
$times = (float) ($argv[1] ?? 1);
$list = [];

while (($line = fgets(STDIN)) !== false) {
    if (sscanf($line, '%f %s %[^$]', $amount, $unit, $what) === 3) {
        $key = trim($what) . "|$unit";
        $list[$key] = ($list[$key] ?? 0) + $times * $amount;
    } elseif (trim($line) !== '') {
        echo '# ', trim($line), "\n";
    }
}

ksort($list);
foreach ($list as $key => $amount) {
    [$what, $unit] = explode('|', $key);
    echo '[ ] ', str_pad($what, 9), "$amount $unit\n";
}
