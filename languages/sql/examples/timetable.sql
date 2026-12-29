-- The next three buses from a stop. How does SQLite find them?
-- EXPLAIN QUERY PLAN says it, before and after an index.
CREATE TABLE departures (stop TEXT, line INTEGER, leaves TEXT);

-- Without an index it reads every row (SCAN) and sorts what it found.
EXPLAIN QUERY PLAN
SELECT line, leaves FROM departures
WHERE stop = 'Harbour' AND leaves >= '08:00'
ORDER BY leaves LIMIT 3;

CREATE INDEX by_stop ON departures (stop, leaves);

-- With it, it opens the stop's page and reads on from eight (SEARCH).
-- The rows are in order already: nothing is left to sort.
EXPLAIN QUERY PLAN
SELECT line, leaves FROM departures
WHERE stop = 'Harbour' AND leaves >= '08:00'
ORDER BY leaves LIMIT 3;
