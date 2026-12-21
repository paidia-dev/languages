<?php
// The fields below the code: standard input, one name a line, and the arguments.
$greeting = $argv[1] ?? 'Hello';

while (($name = fgets(STDIN)) !== false) {
    echo "$greeting, ", trim($name), "!\n";
}
echo "$greeting, everyone!\n";
