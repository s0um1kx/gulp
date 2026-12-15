CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS items (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  dhash TEXT,
  original_filename TEXT,
  relative_path TEXT,
  source_mode TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  captured_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  state TEXT NOT NULL,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  ocr_engine TEXT NOT NULL,
  ocr_text TEXT NOT NULL,
  ocr_gist TEXT NOT NULL,
  ocr_mean_conf REAL NOT NULL,
  ocr_min_code_conf REAL NOT NULL,
  ocr_duration_ms INTEGER NOT NULL,
  signals_json TEXT NOT NULL,
  content_tag TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  verdict_tier TEXT NOT NULL,
  verdict_category TEXT NOT NULL,
  reason_line TEXT NOT NULL,
  rule_evidence_json TEXT NOT NULL,
  trashed_at INTEGER,
  trashed_filename TEXT,
  purge_after_at INTEGER,
  user_feedback TEXT,
  thumb_r2_key TEXT,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_items_user_state ON items(user_id, state);
CREATE INDEX IF NOT EXISTS idx_items_user_updated ON items(user_id, updated_at);
