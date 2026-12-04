-- SQLite rejects the last statement: FORM should be FROM.
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO users (name) VALUES ('Ada'), ('Grace');

SELECT name FORM users;
