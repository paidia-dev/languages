-- Which books did each author write?
CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author_id INTEGER REFERENCES authors (id),
  year INTEGER
);

INSERT INTO authors (name) VALUES ('Ursula K. Le Guin'), ('Stanisław Lem'), ('Octavia E. Butler');
INSERT INTO books (title, author_id, year) VALUES
  ('The Dispossessed', 1, 1974),
  ('Solaris', 2, 1961),
  ('Kindred', 3, 1979),
  ('The Left Hand of Darkness', 1, 1969);

SELECT authors.name, books.title, books.year
FROM authors
JOIN books ON books.author_id = authors.id
ORDER BY books.year;
