<?php
$languages = ['PHP' => 1995, 'Hack' => 2014, 'C & C++' => 1985];
$title = count($languages) . ' languages';
?>
<!doctype html>
<html lang="en">
<title><?= $title ?></title>
<style>
  li:nth-child(odd) { color: tomato; }
</style>

<h1><?= $title ?></h1>
<ul>
<?php foreach ($languages as $name => $year): ?>
  <li><?= htmlspecialchars($name) ?>, <?= $year ?></li>
<?php endforeach ?>
</ul>
</html>
