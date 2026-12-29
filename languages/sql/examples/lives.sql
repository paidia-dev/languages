-- From Leonardo to Einstein in nine lives: each had begun when the
-- one before ended. Galileo and Michelangelo had three days in common.
CREATE TABLE people (name TEXT, born INTEGER, died INTEGER);
INSERT INTO people VALUES
  ('Leonardo', 1452, 1519), ('Michelangelo', 1475, 1564),
  ('Galileo', 1564, 1642), ('Shakespeare', 1564, 1616),
  ('Milton', 1608, 1674), ('Newton', 1643, 1727), ('Bach', 1685, 1750),
  ('Voltaire', 1694, 1778), ('Euler', 1707, 1783),
  ('Mozart', 1756, 1791), ('Humboldt', 1769, 1859),
  ('Darwin', 1809, 1882), ('Curie', 1867, 1934), ('Einstein', 1879, 1955);

WITH RECURSIVE chain AS (
  SELECT * FROM people WHERE name = 'Leonardo'
  UNION ALL
  -- Of all who were alive then, the one who died last.
  SELECT next.* FROM chain JOIN people AS next ON next.name = (
    SELECT name FROM people
    WHERE born <= chain.died AND died > chain.died
    ORDER BY died DESC LIMIT 1)
)
SELECT name, format('%.*c%.*c', born / 25 - 57, '·',
         died / 25 - born / 25 + 1, '▇') AS life, born, died
FROM chain;
