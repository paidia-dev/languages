<?php $languages = ['PHP' => 1995, 'Hack' => 2014, 'C & C++' => 1985]; ?>
<ul>
<?php foreach ($languages as $name => $year): ?>
  <li><?= htmlspecialchars($name) ?>, <?= $year ?></li>
<?php endforeach ?>
</ul>
