-- The nine strongest earthquakes since 1900. How much of all the energy
-- that they released came from each? (Data: US Geological Survey.)
CREATE TABLE quakes (place TEXT, year INTEGER, magnitude REAL);
INSERT INTO quakes VALUES
  ('Chile', 1960, 9.5), ('Alaska', 1964, 9.2), ('Sumatra', 2004, 9.1),
  ('Japan', 2011, 9.1), ('Kamchatka', 1952, 9.0), ('Chile', 2010, 8.8),
  ('Ecuador', 1906, 8.8), ('Kamchatka', 2025, 8.8),
  ('Rat Islands', 1965, 8.7);

-- Two steps of magnitude more are a thousand times the energy.
WITH released AS (
  SELECT *, pow(1000, magnitude / 2) AS energy FROM quakes
)
SELECT place || ' ' || year AS earthquake,
       format('%.*c', 40 * energy / sum(energy) OVER (), '▇') AS energy,
       format('%d %%', 100 * energy / sum(energy) OVER ()) AS share,
       magnitude
FROM released
ORDER BY magnitude DESC, year;
