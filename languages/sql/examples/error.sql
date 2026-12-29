-- Which countries have two of these Decade Volcanoes or more?
-- WHERE looks at one row at a time, so it cannot count: HAVING can.
CREATE TABLE volcanoes (name TEXT, country TEXT);
INSERT INTO volcanoes VALUES
  ('Etna', 'Italy'), ('Vesuvius', 'Italy'), ('Teide', 'Spain'),
  ('Sakurajima', 'Japan'), ('Unzen', 'Japan'), ('Merapi', 'Indonesia');

SELECT country, count(*) AS volcanoes
FROM volcanoes
WHERE count(*) >= 2
GROUP BY country;
