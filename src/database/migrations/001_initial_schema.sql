PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_name TEXT NOT NULL,
  current_name TEXT NOT NULL,
  original_path TEXT NOT NULL,
  current_path TEXT NOT NULL UNIQUE,
  extension TEXT NOT NULL,
  file_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  indexed_at TEXT NOT NULL,
  content_hash TEXT,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL UNIQUE,
  extracted_title TEXT,
  extracted_author TEXT,
  extracted_text_summary TEXT,
  extracted_text TEXT,
  extraction_status TEXT NOT NULL,
  extraction_error TEXT,
  FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL,
  department_id INTEGER NOT NULL,
  relationship_type TEXT NOT NULL,
  confidence REAL NOT NULL,
  confirmed_by_user INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE,
  FOREIGN KEY(department_id) REFERENCES departments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS file_tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL,
  tag TEXT NOT NULL,
  tag_type TEXT NOT NULL,
  confidence REAL NOT NULL,
  confirmed_by_user INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  capabilities TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_active_at TEXT
);

CREATE TABLE IF NOT EXISTS agent_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requesting_agent_id TEXT,
  assigned_agent_id TEXT,
  user_command TEXT NOT NULL,
  parsed_intent TEXT NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS action_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  requesting_agent TEXT NOT NULL,
  acting_agent TEXT NOT NULL,
  user_command TEXT,
  parsed_intent TEXT,
  action_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  previous_value TEXT,
  proposed_value TEXT,
  confirmation_status TEXT NOT NULL,
  result TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS rename_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL,
  old_name TEXT NOT NULL,
  new_name TEXT NOT NULL,
  old_path TEXT NOT NULL,
  new_path TEXT NOT NULL,
  reason TEXT NOT NULL,
  confirmed_by_user INTEGER NOT NULL,
  renamed_at TEXT NOT NULL,
  FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS version_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER NOT NULL,
  version TEXT NOT NULL,
  related_file_id INTEGER,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_confirmations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_log_id INTEGER NOT NULL,
  prompt TEXT NOT NULL,
  user_response TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY(action_log_id) REFERENCES action_log(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS indexed_folders (
  path TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  indexed_at TEXT NOT NULL,
  last_event_at TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
