<?php
// Writes library.json (library.ts reads it) from the declarations PHP's source has of its own
// functions, classes and constants, `*.stub.php`. Run by the interpreter the package ships
// (stubs.ts): what this build does not have, by an `#if` or an extension left out, is not listed.
//
//   php stubs.php <directory of stubs>
declare(strict_types=1);

/** A declaration on one line, without the attributes of its parameters. */
function tidy(string $text): string
{
    return trim(preg_replace(['/#\[[^\]]*\]\s*/', '/\s+/'], ['', ' '], $text));
}

/** A constant's value as code; nothing for an array or an object. */
function shown(mixed $value): string
{
    return match (true) {
        is_string($value) && preg_match('/[\x00-\x1f]/', $value) => ' = "' . addcslashes($value, "\0..\37\"\\\$") . '"',
        is_scalar($value) || $value === null => ' = ' . var_export($value, true),
        default => '',
    };
}

/** What a comment and an attribute say beyond the declaration, for a reader. */
function notes(string $doc, string $attributes): array
{
    $notes = [];
    if (preg_match('/^\s*\*\s*@deprecated\b/m', $doc) || str_contains($attributes, 'Deprecated')) {
        $since = preg_match('/since:\s*[\'"]([^\'"]+)/', $attributes, $m) ? " since PHP $m[1]" : '';
        $why = preg_match('/message:\s*(["\'])(.*?)\1/s', $attributes, $m) ? ": $m[2]" : '';
        $notes[] = "Deprecated$since$why.";
    }
    if (preg_match_all('/@param\s+(\S+(?:\s*[|,]\s*\S+)*)\s+(\$\w+)/', $doc, $all, PREG_SET_ORDER))
        foreach ($all as [, $type, $name])
            $notes[] = "`$name`: `$type`";
    if (preg_match('/@return\s+([^\n*]+)/', $doc, $m))
        $notes[] = 'Returns `' . trim($m[1]) . '`';
    return $notes;
}

function entry(string $name, string $signature, array $notes): array
{
    return ['name' => $name, 'signature' => $signature] + ($notes ? ['notes' => $notes] : []);
}

$library = ['functions' => [], 'classes' => [], 'constants' => []];

$files = iterator_to_array(new RegexIterator(
    new RecursiveIteratorIterator(new RecursiveDirectoryIterator($argv[1])),
    '/\.stub\.php$/',
), false);
usort($files, fn($a, $b) => strcmp((string) $a, (string) $b));

foreach ($files as $file) {
    $tokens = PhpToken::tokenize(file_get_contents((string) $file));
    $namespace = '';
    $doc = $attributes = $text = '';
    $class = null;         // the class the declarations belong to
    $classDepth = 0;
    $depth = $round = 0;   // braces; parentheses and brackets
    $count = count($tokens);

    for ($i = 0; $i < $count; $i++) {
        $token = $tokens[$i];
        if ($token->is([T_OPEN_TAG, T_INLINE_HTML])) continue;
        if ($token->is(T_DOC_COMMENT)) {
            $doc = $token->text;
            continue;
        }
        if ($token->is(T_COMMENT)) continue;
        if ($token->is(T_ATTRIBUTE) && $round === 0) {
            for ($open = 0; $i < $count; $i++) {
                $attributes .= $tokens[$i]->text;
                if ($tokens[$i]->is([T_ATTRIBUTE, '['])) $open++;
                if ($tokens[$i]->is(']') && --$open === 0) break;
            }
            continue;
        }
        if ($token->is(['(', '[', T_ATTRIBUTE])) $round++;
        if ($token->is([')', ']'])) $round--;
        $ends = $round === 0 && $token->is([';', '{', '}']);
        if (!$ends) {
            $text .= $token->text;
            continue;
        }

        // A declaration ends here: `;`, or the brace of its body.
        $declaration = tidy($text);
        $said = notes($doc, $attributes);
        if ($token->is('}')) {
            $depth--;
            if ($class !== null && $depth === $classDepth) $class = null;
        } elseif (preg_match('/^namespace\b\s*(\S*)/', $declaration, $m)) {
            $namespace = $m[1] === '' ? '' : "$m[1]\\";
            if ($token->is('{')) $depth++;
        } elseif (preg_match('/^((?:abstract |final |readonly )*(?:class|interface|trait|enum)) (\w+)(.*)$/', $declaration, $m)) {
            $name = $namespace . $m[2];
            // A fiber cannot run here (playground.c).
            $exists = $name !== 'Fiber' && class_exists($name) || interface_exists($name) || trait_exists($name);
            $parents = [];
            if (preg_match_all('/[\\\\\w]+/', preg_replace('/^\s*:\s*\w+/', '', $m[3]), $all))
                $parents = array_values(array_map(
                    fn($p) => substr($p, strrpos("\\$p", '\\')),
                    array_diff($all[0], ['extends', 'implements']),
                ));
            $class = $name;
            $classDepth = $depth++;
            if ($exists)
                $library['classes'][$name] = entry($name, $declaration, $said)
                    + ['parents' => $parents, 'members' => []];
        } elseif (preg_match('/^((?:\w+ )*)function (&?)(\w+) ?\(/', $declaration, $m)) {
            $name = $m[3];
            if ($class === null) {
                if (function_exists($namespace . $name))
                    $library['functions'][$namespace . $name] =
                        entry($namespace . $name, $declaration, $said);
            } elseif (isset($library['classes'][$class]) && method_exists($class, $name)
                && !str_contains($m[1], 'private '))
                $library['classes'][$class]['members'][] = entry($name, $declaration, $said)
                    + ['kind' => 'method', 'isStatic' => str_contains($m[1], 'static ')];
            if ($token->is('{')) $depth++;
        } elseif (preg_match('/^((?:\w+ )*)const (?:[^=]* )?(\w+) ?=/', $declaration, $m)) {
            $name = $m[2];
            if ($class === null) {
                if (defined($namespace . $name)) {
                    $value = shown(@constant($namespace . $name));
                    $library['constants'][$namespace . $name] =
                        entry($namespace . $name, "const $namespace$name$value", $said);
                }
            } elseif (isset($library['classes'][$class]) && defined("$class::$name")) {
                $library['classes'][$class]['members'][] = entry(
                    $name,
                    preg_replace('/ ?=.*$/s', '', $declaration) . shown(@constant("$class::$name")),
                    $said,
                ) + ['kind' => 'constant', 'isStatic' => true];
            }
        } elseif ($class !== null && isset($library['classes'][$class])) {
            if (preg_match('/^case (\w+)/', $declaration, $m))
                $library['classes'][$class]['members'][] = entry($m[1], $declaration, $said)
                    + ['kind' => 'case', 'isStatic' => true];
            elseif (preg_match('/^((?:[\w\\\\?|()]+ )*)\$(\w+)/', $declaration, $m)
                && !str_contains($m[1], 'private '))
                $library['classes'][$class]['members'][] = entry(
                    $m[2],
                    preg_replace('/ ?= ?UNKNOWN$/', '', $declaration),
                    $said,
                ) + ['kind' => 'property', 'isStatic' => str_contains($m[1], 'static ')];
            if ($token->is('{')) $depth++;
        } elseif ($token->is('{')) $depth++;
        $doc = $attributes = $text = '';
    }
}

// The command line makes these itself.
foreach (['STDIN' => 'input', 'STDOUT' => 'output', 'STDERR' => 'error output'] as $name => $what)
    $library['constants'][$name] = entry($name, "const $name", ["The program's standard $what, open"]);

foreach ($library as &$entries) {
    ksort($entries);
    $entries = array_values($entries);
}
echo json_encode($library, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), "\n";
