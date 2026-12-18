"""SQLite 存储与迁移管理（严守用户隔离、版本号冲突与删除墓碑）。"""

from __future__ import annotations

import sqlite3
from pathlib import Path


SCHEMA_SQL = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY,
    expires_at TEXT NOT NULL,
    used_by TEXT,
    used_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    deleted_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deleted_accounts (
    user_id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    deleted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    csrf_token TEXT NOT NULL,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS records (
    user_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    cursor_seq INTEGER NOT NULL,
    PRIMARY KEY(user_id, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_records_user_cursor ON records(user_id, cursor_seq);

CREATE TABLE IF NOT EXISTS sync_ops (
    user_id TEXT NOT NULL,
    op_id TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    PRIMARY KEY(user_id, op_id)
);

CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    rel_path TEXT NOT NULL,
    deleted_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_user ON media_files(user_id);

CREATE TABLE IF NOT EXISTS shares (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL,
    invitee_user_id TEXT NOT NULL,
    outfit_name TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    media_ids_json TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    allow_feedback INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS share_feedback (
    id TEXT PRIMARY KEY,
    share_id TEXT NOT NULL,
    author_user_id TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(share_id) REFERENCES shares(id)
);

CREATE TABLE IF NOT EXISTS tryon_jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    simulated INTEGER NOT NULL DEFAULT 1,
    consent_confirmed INTEGER NOT NULL DEFAULT 0,
    outfit_snapshot_json TEXT NOT NULL,
    result_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


def connect_db(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path) -> None:
    conn = connect_db(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'))"
        )
        conn.commit()
    finally:
        conn.close()


def next_cursor(conn: sqlite3.Connection, user_id: str) -> int:
    row = conn.execute(
        "SELECT COALESCE(MAX(cursor_seq), 0) AS mx FROM records WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    return int(row["mx"]) + 1
