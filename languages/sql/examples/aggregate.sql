-- Orders and revenue per region.
CREATE TABLE sales (region TEXT, product TEXT, amount REAL);

INSERT INTO sales VALUES
  ('north', 'pen', 20.5),
  ('north', 'book', 45),
  ('north', 'lamp', 75),
  ('south', 'pen', 12),
  ('south', 'lamp', 80),
  ('east', 'book', 30);

SELECT region,
       count(*) AS orders,
       sum(amount) AS total,
       round(avg(amount), 2) AS average
FROM sales
GROUP BY region
HAVING total > 50
ORDER BY total DESC;
