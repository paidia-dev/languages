-- A recursive query and a window function: the Fibonacci numbers and their running sum.
WITH RECURSIVE fib (n, a, b) AS (
  SELECT 1, 0, 1
  UNION ALL
  SELECT n + 1, b, a + b FROM fib WHERE n < 10
)
SELECT n, a AS fibonacci, sum(a) OVER (ORDER BY n) AS running_total
FROM fib;
