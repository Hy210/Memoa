CREATE TABLE push_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  sealed TEXT NOT NULL
) STRICT;

CREATE TABLE guild_alerts (
  endpoint_hash TEXT PRIMARY KEY,
  sealed TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  hero_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  sent TEXT,
  FOREIGN KEY (connection_id, hero_id) REFERENCES heroes(connection_id, id) ON DELETE CASCADE
) STRICT;
