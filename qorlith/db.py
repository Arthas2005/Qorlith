"""SQLite data layer: connections, transactions, versioned migrations, backups.

Uses only the standard library ``sqlite3`` module. All data lives in a single
file: instance/qorlith.db (outside public_html).
"""
import glob
import json
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone

from flask import current_app, g

MIGRATIONS_DIR = os.path.join(os.path.dirname(__file__), "migrations")


def utcnow():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def connect(path):
    conn = sqlite3.connect(path, timeout=10, isolation_level=None, detect_types=0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 8000")
    try:
        conn.execute("PRAGMA journal_mode = WAL")
    except sqlite3.DatabaseError:
        pass
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def get_db():
    if "db" not in g:
        g.db = connect(current_app.config["DATABASE"])
        g.tx_depth = 0
    return g.db


def close_db(_exc=None):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


@contextmanager
def tx():
    """Write transaction. BEGIN IMMEDIATE takes the write lock up front, so
    concurrent duplicate requests (double clicks, replays) are serialized and
    the second one sees the first one's result — key for XP anti-cheat."""
    conn = get_db()
    depth = g.get("tx_depth", 0)
    if depth == 0:
        conn.execute("BEGIN IMMEDIATE")
    g.tx_depth = depth + 1
    try:
        yield conn
    except Exception:
        g.tx_depth -= 1
        if g.tx_depth == 0:
            conn.execute("ROLLBACK")
        raise
    else:
        g.tx_depth -= 1
        if g.tx_depth == 0:
            conn.execute("COMMIT")


def row_to_dict(row):
    return dict(row) if row is not None else None


def query(sql, params=(), one=False):
    cur = get_db().execute(sql, params)
    rows = cur.fetchall()
    cur.close()
    if one:
        return dict(rows[0]) if rows else None
    return [dict(r) for r in rows]


def scalar(sql, params=(), default=0):
    row = get_db().execute(sql, params).fetchone()
    if row is None or row[0] is None:
        return default
    return row[0]


def execute(sql, params=()):
    cur = get_db().execute(sql, params)
    return cur.lastrowid


def jloads(value, default=None):
    if not value:
        return default
    try:
        return json.loads(value)
    except (ValueError, TypeError):
        return default


# --------------------------------------------------------------------------
# Migrations
# --------------------------------------------------------------------------

def _migration_files():
    files = []
    for path in glob.glob(os.path.join(MIGRATIONS_DIR, "*.sql")):
        m = re.match(r"^(\d+)_", os.path.basename(path))
        if m:
            files.append((int(m.group(1)), path))
    return sorted(files)


def migrate(db_path, backup_dir=None, keep=14):
    """Apply pending numbered migrations exactly once, in order.
    A backup is taken before touching an existing database."""
    existed = os.path.exists(db_path) and os.path.getsize(db_path) > 0
    conn = connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)"
        )
        applied = {r[0] for r in conn.execute("SELECT version FROM schema_migrations")}
        pending = [(v, p) for v, p in _migration_files() if v not in applied]
        if not pending:
            return []
        if existed and backup_dir and applied:
            backup_database(conn, backup_dir, keep, label="pre-migration")
        done = []
        for version, path in pending:
            with open(path, "r", encoding="utf-8") as fh:
                script = fh.read()
            conn.execute("BEGIN EXCLUSIVE")
            try:
                # Another worker may have applied it while we waited for the lock.
                if conn.execute("SELECT 1 FROM schema_migrations WHERE version=?", (version,)).fetchone():
                    conn.execute("COMMIT")
                    continue
                for statement in _split_sql(script):
                    conn.execute(statement)
                conn.execute(
                    "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?,?,?)",
                    (version, os.path.basename(path), utcnow()),
                )
                conn.execute("COMMIT")
                done.append(version)
            except Exception:
                conn.execute("ROLLBACK")
                raise
        return done
    finally:
        conn.close()


def _split_sql(script):
    """Split a migration script into statements (handles triggers' BEGIN..END)."""
    statements, buf = [], []
    for line in script.splitlines():
        stripped = line.strip()
        if stripped.startswith("--") and not buf:
            continue
        buf.append(line)
        candidate = "\n".join(buf).strip()
        if candidate.endswith(";") and sqlite3.complete_statement(candidate):
            statements.append(candidate)
            buf = []
    tail = "\n".join(buf).strip()
    if tail:
        statements.append(tail)
    return statements


# --------------------------------------------------------------------------
# Backups
# --------------------------------------------------------------------------

def backup_database(conn, backup_dir, keep=14, label="daily"):
    os.makedirs(backup_dir, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    target = os.path.join(backup_dir, "qorlith-%s-%s.db" % (stamp, label))
    dest = sqlite3.connect(target)
    try:
        conn.backup(dest)
    finally:
        dest.close()
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass
    backups = sorted(glob.glob(os.path.join(backup_dir, "qorlith-*.db")))
    for old in backups[:-keep] if keep > 0 else []:
        try:
            os.remove(old)
        except OSError:
            pass
    return target


def maybe_daily_backup():
    """Called opportunistically on requests (no cron/daemon needed)."""
    cfg = current_app.config
    if cfg.get("TESTING"):
        return
    conn = get_db()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    row = conn.execute("SELECT value FROM app_meta WHERE key='last_backup'").fetchone()
    if row and row[0] == today:
        return
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT value FROM app_meta WHERE key='last_backup'").fetchone()
        if row and row[0] == today:
            conn.execute("COMMIT")
            return
        conn.execute(
            "INSERT INTO app_meta(key,value) VALUES('last_backup',?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (today,),
        )
        conn.execute("COMMIT")
    except sqlite3.OperationalError:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.OperationalError:
            pass
        return
    try:
        backup_database(conn, cfg["BACKUP_DIR"], cfg.get("BACKUP_KEEP", 14), label="daily")
    except Exception as exc:  # backups must never break the app
        current_app.logger.warning("daily backup failed: %s", exc)


def init_app(app):
    migrate(app.config["DATABASE"], app.config["BACKUP_DIR"], app.config.get("BACKUP_KEEP", 14))
    try:
        os.chmod(app.config["DATABASE"], 0o600)
    except OSError:
        pass
    app.teardown_appcontext(close_db)

    @app.cli.command("backup")
    def backup_cmd():
        """Create a database backup now."""
        conn = connect(app.config["DATABASE"])
        print(backup_database(conn, app.config["BACKUP_DIR"], app.config.get("BACKUP_KEEP", 14), "manual"))
        conn.close()
