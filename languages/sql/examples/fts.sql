-- A full-text index (FTS5): MATCH finds the words, bm25 ranks them.
CREATE VIRTUAL TABLE notes USING fts5(title, body);

INSERT INTO notes VALUES
  ('Shopping', 'milk, bread and a jar of honey'),
  ('Garden', 'plant the tomatoes and the honeysuckle'),
  ('Work', 'review the quarterly report');

SELECT title, highlight(notes, 1, '[', ']') AS hit
FROM notes
WHERE notes MATCH 'honey*'
ORDER BY rank;
