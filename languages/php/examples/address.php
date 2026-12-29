<?php
// A title becomes the address of its page. |> hands the text from step to step.
const PLAIN = [
    'è' => 'e', 'é' => 'e', 'û' => 'u', 'ü' => 'u', 'ñ' => 'n', 'ß' => 'ss',
    '&' => ' and ', '’' => '',
];

function address(string $title): string
{
    return $title
        |> mb_strtolower(...)
        |> (fn($text) => strtr($text, PLAIN))
        |> (fn($text) => preg_replace('/[^a-z0-9]+/', '-', $text))
        |> (fn($text) => trim($text, '-'));
}

$titles = [
    'Crème brûlée & Coffee',
    '10 Ways to Peel an Orange!',
    'Granny’s Straßen-Café, since 1931',
];
foreach ($titles as $title) {
    echo "$title\n  /", address($title), "\n";
}
