-- Search the cards of a museum: what was found under water?
CREATE VIRTUAL TABLE cards USING fts5(thing, card, tokenize = 'porter');
INSERT INTO cards VALUES
  ('Antikythera mechanism', 'Gears of bronze that foretold eclipses.
    Sponge divers saw the wreck of the ship that carried it.'),
  ('Rosetta Stone', 'One decree in three scripts.
    Soldiers found it in the wall of an old fort.'),
  ('Riace bronzes', 'Two warriors, larger than life.
    A diver noticed an arm in the sand of the sea floor.'),
  ('Lewis chessmen', 'Kings, queens and knights of walrus ivory,
    found on a beach in Scotland.'),
  ('Vasa', 'A warship that sank on her first voyage.
    She lay in the harbour of Stockholm for 333 years.');

-- Each word finds its other forms too: `sink` finds "sinking", and `dive*`
-- all that begins like that. The best match comes first.
SELECT thing, snippet(cards, 1, '[', ']', '…', 8) AS found
FROM cards
WHERE cards MATCH 'dive* OR wreck OR harbour'
ORDER BY rank;
