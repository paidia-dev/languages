CREATE TABLE "planets" (
  "name" text PRIMARY KEY,
  "radius_km" int NOT NULL
);

CREATE TABLE "moons" (
  "name" text PRIMARY KEY,
  "planet" text NOT NULL
);

ALTER TABLE "moons" ADD FOREIGN KEY ("planet") REFERENCES "planets" ("name") DEFERRABLE INITIALLY IMMEDIATE;

-- Defer constraint checking for INSERT
BEGIN;
SET CONSTRAINTS ALL DEFERRED;

INSERT INTO "planets" ("name", "radius_km")
VALUES
  ('Earth', 6371),
  ('Mars', 3390),
  ('Venus', 6052);
INSERT INTO "moons" ("name", "planet")
VALUES
  ('Moon', 'Earth'),
  ('Phobos', 'Mars'),
  ('Deimos', 'Mars');

SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
