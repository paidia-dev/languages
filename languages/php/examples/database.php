<?php
// A small theatre that never sells a seat twice: the database sees to that.
$db = new PDO('sqlite::memory:');
$db->exec('CREATE TABLE ticket (row TEXT, seat INTEGER, name TEXT, UNIQUE (row, seat))');

$sell = $db->prepare('INSERT INTO ticket VALUES (?, ?, ?)');

function order(string $name, string $row, int ...$seats): void
{
    global $db, $sell;
    // All seats of an order, or none: a transaction can be taken back.
    $db->beginTransaction();
    try {
        foreach ($seats as $seat) {
            $sell->execute([$row, $seat, $name]);
        }
        $db->commit();
        echo "$name: enjoy the play!\n";
    } catch (PDOException) {
        $db->rollBack();
        echo "$name: sorry, $row$seat is taken.\n";
    }
}

order('Ines', 'B', 4, 5);
order('Karl', 'B', 2, 3, 4);
order('Lou', 'A', 3);

$sold = $db->query('SELECT row || seat, name FROM ticket')->fetchAll(PDO::FETCH_KEY_PAIR);
echo "\n";
foreach (['A', 'B', 'C'] as $row) {
    echo $row, ' ';
    foreach (range(1, 6) as $seat) {
        echo isset($sold[$row . $seat]) ? '■ ' : '□ ';
    }
    echo "\n";
}
