CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players(id),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'link')),
  image_key TEXT,
  url TEXT,
  title TEXT,
  og_image TEXT,
  caption TEXT,
  tags TEXT NOT NULL DEFAULT ',',
  created_at INTEGER NOT NULL
);
CREATE INDEX posts_created_at ON posts (created_at);
