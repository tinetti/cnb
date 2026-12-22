CREATE TABLE cars (
  id INTEGER PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players(id),
  slot INTEGER NOT NULL,
  name TEXT NOT NULL,
  url TEXT,
  price INTEGER NOT NULL,
  image_key TEXT NOT NULL
);
CREATE TABLE entries (
  player_id INTEGER NOT NULL REFERENCES players(id),
  slot INTEGER NOT NULL,
  car_id INTEGER NOT NULL REFERENCES cars(id),
  PRIMARY KEY (player_id, slot)
);
INSERT INTO cars (player_id, slot, name, url, price, image_key) SELECT player_id, slot, name, url, price, image_key FROM picks;
INSERT INTO entries (player_id, slot, car_id) SELECT player_id, slot, id FROM cars;
DROP TABLE picks;
