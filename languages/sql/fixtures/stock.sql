-- What the check makes a database file of.
PRAGMA journal_mode = WAL;
CREATE TABLE items (sku TEXT PRIMARY KEY, pieces INTEGER);
INSERT INTO items VALUES ('tea', 12), ('coffee', 0);
