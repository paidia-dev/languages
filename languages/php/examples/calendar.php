<?php
// A month with its birthdays, ready to print. Change the month, or add yours.
$month = new DateTimeImmutable('2027-04-01');
$birthdays = [4 => 'Ida', 17 => 'Nana', 29 => 'Bo & Al'];

// The first day stands in the column of its weekday: 1 is Monday's.
$column = $month->format('N');
?>
<!doctype html>
<html lang="en">
<title><?= $month->format('F Y') ?></title>
<style>
  body { font: 1rem system-ui; color: #223; background: #fff8ec; }
  h1 { color: #b8442c; margin: .5rem; }
  main { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
  b, p { margin: 0; padding: .2rem .3rem; }
  p { min-height: 2.6rem; border-radius: .4rem; background: white; }
  .cake { background: #ffd27a; }
  small { display: block; }
</style>

<h1><?= $month->format('F Y') ?></h1>
<main>
  <b>M</b> <b>T</b> <b>W</b> <b>T</b> <b>F</b> <b>S</b> <b>S</b>
<?php foreach (range(1, $month->format('t')) as $day): ?>
  <p style="grid-column: <?= $day === 1 ? $column : 'auto' ?>"
<?php if (isset($birthdays[$day])): ?>
    class="cake"><?= $day ?> 🎂 <small><?= htmlspecialchars($birthdays[$day]) ?></small></p>
<?php else: ?>
    ><?= $day ?></p>
<?php endif ?>
<?php endforeach ?>
</main>
</html>
