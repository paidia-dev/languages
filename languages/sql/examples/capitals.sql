-- Which river passes the most capital cities? Not the longest one.
CREATE TABLE rivers (name TEXT PRIMARY KEY, km INTEGER);
CREATE TABLE capitals (
  city TEXT PRIMARY KEY,
  river TEXT REFERENCES rivers,
  nth INTEGER  -- counted from the source of the river
);

INSERT INTO rivers VALUES ('Danube', 2850), ('Nile', 6650),
  ('Mekong', 4350), ('Niger', 4180), ('Seine', 777), ('Thames', 346);
INSERT INTO capitals VALUES
  ('Vienna', 'Danube', 1), ('Bratislava', 'Danube', 2),
  ('Budapest', 'Danube', 3), ('Belgrade', 'Danube', 4),
  ('Juba', 'Nile', 1), ('Khartoum', 'Nile', 2), ('Cairo', 'Nile', 3),
  ('Vientiane', 'Mekong', 1), ('Phnom Penh', 'Mekong', 2),
  ('Bamako', 'Niger', 1), ('Niamey', 'Niger', 2),
  ('Paris', 'Seine', 1), ('London', 'Thames', 1);

SELECT river, km, count(*) AS capitals,
       group_concat(city, ' → ' ORDER BY nth) AS "on the way to the sea"
FROM capitals JOIN rivers ON name = river
GROUP BY river
HAVING capitals > 1
ORDER BY capitals DESC, km DESC;
