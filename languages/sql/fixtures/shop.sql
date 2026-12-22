-- A database of a site's own, as a script.
CREATE TABLE products (sku TEXT PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO products VALUES ('tea', 'Green tea'), ('coffee', 'Coffee');
