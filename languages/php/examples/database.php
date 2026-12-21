<?php
// SQLite in memory, through PDO, with prepared statements.
$db = new PDO('sqlite::memory:');
$db->exec('CREATE TABLE book (title TEXT, year INTEGER)');

$insert = $db->prepare('INSERT INTO book VALUES (:title, :year)');
$insert->execute(['title' => 'Emma', 'year' => 1815]);
$insert->execute(['title' => 'Middlemarch', 'year' => 1871]);
$insert->execute(['title' => 'Dracula', 'year' => 1897]);

$recent = $db->prepare('SELECT title, year FROM book WHERE year > ? ORDER BY title');
$recent->execute([1850]);
foreach ($recent->fetchAll(PDO::FETCH_OBJ) as $book) {
    echo "{$book->title} ({$book->year})\n";
}
