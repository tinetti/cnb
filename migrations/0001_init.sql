CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE);
CREATE TABLE picks (
  player_id INTEGER NOT NULL REFERENCES players(id),
  slot INTEGER NOT NULL,
  name TEXT NOT NULL,
  url TEXT,
  price INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  PRIMARY KEY (player_id, slot)
);
CREATE TABLE votes (voter_id INTEGER PRIMARY KEY REFERENCES players(id), target_id INTEGER NOT NULL REFERENCES players(id));
