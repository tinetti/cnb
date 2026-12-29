CREATE TABLE garages (
  id INTEGER PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players(id),
  daily_id INTEGER NOT NULL REFERENCES cars(id),
  sports_id INTEGER NOT NULL REFERENCES cars(id),
  xfactor_id INTEGER NOT NULL REFERENCES cars(id),
  submitted INTEGER NOT NULL
);
CREATE TABLE ballots (
  voter_id INTEGER NOT NULL REFERENCES players(id),
  rank INTEGER NOT NULL CHECK (rank IN (1, 2, 3)),
  garage_id INTEGER NOT NULL REFERENCES garages(id),
  PRIMARY KEY (voter_id, rank),
  UNIQUE (voter_id, garage_id)
);
INSERT INTO garages (player_id, daily_id, sports_id, xfactor_id, submitted)
SELECT d.player_id, d.car_id, s.car_id, x.car_id, 1 FROM entries d
JOIN entries s ON s.player_id = d.player_id AND s.slot = 1
JOIN entries x ON x.player_id = d.player_id AND x.slot = 2
WHERE d.slot = 0 ORDER BY d.player_id;
