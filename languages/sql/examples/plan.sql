-- How does SQLite find the rows? EXPLAIN QUERY PLAN says it, before and after an index.
CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author_id INTEGER REFERENCES authors (id),
  year INTEGER
);

-- It reads every book (SCAN) and sorts what it found.
EXPLAIN QUERY PLAN
SELECT title FROM books
WHERE author_id IN (SELECT id FROM authors WHERE name LIKE 'Ursula%')
ORDER BY year;

CREATE INDEX books_by_author ON books (author_id);
CREATE INDEX authors_by_name ON authors (name COLLATE NOCASE);

-- Now it looks up the authors by name, and the books of each (SEARCH).
-- LIKE takes capitals and small letters alike, so an index for it must too: NOCASE.
EXPLAIN QUERY PLAN
SELECT title FROM books
WHERE author_id IN (SELECT id FROM authors WHERE name LIKE 'Ursula%')
ORDER BY year;
