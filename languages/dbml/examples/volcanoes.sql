CREATE TABLE "volcanoes" (
  "name" text PRIMARY KEY,
  "country" text NOT NULL,
  "metres" int NOT NULL
);

CREATE TABLE "eruptions" (
  "volcano" text NOT NULL,
  "year" int NOT NULL,
  "size" int NOT NULL
);

COMMENT ON COLUMN "eruptions"."size" IS 'From 0 to 8';

ALTER TABLE "eruptions" ADD FOREIGN KEY ("volcano") REFERENCES "volcanoes" ("name") DEFERRABLE INITIALLY IMMEDIATE;

-- Defer constraint checking for INSERT
BEGIN;
SET CONSTRAINTS ALL DEFERRED;

INSERT INTO "volcanoes" ("name", "country", "metres")
VALUES
  ('Vesuvius', 'Italy', 1281),
  ('Tambora', 'Indonesia', 2850),
  ('Krakatoa', 'Indonesia', 813),
  ('Pinatubo', 'Philippines', 1486);
INSERT INTO "eruptions" ("volcano", "year", "size")
VALUES
  ('Vesuvius', 79, 5),
  ('Tambora', 1815, 7),
  ('Krakatoa', 1883, 6),
  ('Pinatubo', 1991, 6);

SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
