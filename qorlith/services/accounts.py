"""Account lifecycle: creation with defaults, data export, deletion."""
import json
import os

from flask import current_app
from werkzeug.security import generate_password_hash

from .. import db
from ..jalali import utc_str

DEFAULT_CATEGORIES = [
    ("مطالعه", "#4FC3F7", "book", "study"),
    ("کتاب‌خوانی", "#7FD1FF", "book", "reading"),
    ("یادگیری", "#9AD0EC", "spark", "learning"),
    ("کار عمیق", "#FF9F43", "bolt", "deep_work"),
    ("پروژه", "#FFB86B", "cube", "project_completion"),
    ("ورزش", "#5BD68A", "pulse", "exercise"),
    ("سلامت", "#7BE0A0", "leaf", "healthy_habits"),
    ("روتین", "#E53945", "loop", "routine"),
    ("شخصی", "#B39DDB", "dot", "organization"),
]

DEFAULT_WIDGETS = [
    {"id": "welcome", "size": "l", "hidden": False},
    {"id": "character", "size": "m", "hidden": False},
    {"id": "missions", "size": "m", "hidden": False},
    {"id": "schedule", "size": "m", "hidden": False},
    {"id": "quests", "size": "m", "hidden": False},
    {"id": "habits", "size": "m", "hidden": False},
    {"id": "goals", "size": "m", "hidden": False},
    {"id": "focus", "size": "s", "hidden": False},
    {"id": "quick", "size": "s", "hidden": False},
    {"id": "weekly", "size": "m", "hidden": False},
    {"id": "eye", "size": "s", "hidden": False},
    {"id": "world", "size": "s", "hidden": False},
]

FOCUS_LAYOUT = [
    {"id": "welcome", "size": "l", "hidden": False},
    {"id": "missions", "size": "m", "hidden": False},
    {"id": "focus", "size": "s", "hidden": False},
    {"id": "schedule", "size": "s", "hidden": False},
    {"id": "habits", "size": "m", "hidden": False},
    {"id": "quick", "size": "m", "hidden": False},
]


def create_user(username, password, display_name="", email=None, is_demo=False, timezone="Asia/Tehran"):
    now = utc_str()
    with db.tx():
        uid = db.execute(
            "INSERT INTO users(username, email, password_hash, display_name, is_demo, created_at) VALUES (?,?,?,?,?,?)",
            (username, email or None, generate_password_hash(password), display_name or username, 1 if is_demo else 0, now))
        db.execute("INSERT INTO user_settings(user_id, timezone, updated_at) VALUES (?,?,?)", (uid, timezone, now))
        for i, (name, color, icon, skill) in enumerate(DEFAULT_CATEGORIES):
            db.execute("INSERT INTO categories(user_id, name, color, icon, skill_key, sort) VALUES (?,?,?,?,?,?)",
                       (uid, name, color, icon, skill, i))
        db.execute("INSERT INTO user_dashboard_layouts(user_id, name, widgets, is_active, created_at) VALUES (?,?,?,1,?)",
                   (uid, "چیدمان اصلی", json.dumps(DEFAULT_WIDGETS), now))
        db.execute("INSERT INTO user_dashboard_layouts(user_id, name, widgets, is_active, created_at) VALUES (?,?,?,0,?)",
                   (uid, "حالت تمرکز", json.dumps(FOCUS_LAYOUT), now))
        db.execute("INSERT INTO world_progress(user_id, updated_at) VALUES (?,?)", (uid, now))
        db.execute("INSERT INTO user_levels(user_id, level, reached_at, total_xp) VALUES (?,1,?,0)", (uid, now))
        for r in db.query("SELECT id FROM rewards WHERE unlock_type='level' AND unlock_value='1'"):
            db.execute("INSERT OR IGNORE INTO user_rewards(user_id, reward_id, unlocked_at) VALUES (?,?,?)", (uid, r["id"], now))
        db.execute("INSERT INTO activity_logs(user_id, action, entity_type, entity_id, detail, local_date, created_at) "
                   "VALUES (?,?,?,?,?,date('now'),?)", (uid, "register", "user", uid, "", now))
    return uid


EXPORT_TABLES = [
    ("user_settings", "user_id"), ("user_dashboard_layouts", "user_id"), ("categories", "user_id"),
    ("tags", "user_id"), ("tasks", "user_id"), ("goals", "user_id"), ("habits", "user_id"),
    ("habit_logs", "user_id"), ("quests", "user_id"), ("focus_sessions", "user_id"),
    ("journal_entries", "user_id"), ("notifications", "user_id"), ("reminders", "user_id"),
    ("xp_transactions", "user_id"), ("user_levels", "user_id"), ("user_skills", "user_id"),
    ("skill_transactions", "user_id"), ("user_achievements", "user_id"), ("user_rewards", "user_id"),
    ("world_progress", "user_id"), ("activity_logs", "user_id"),
]


def export_user(uid):
    user = db.query("SELECT id, username, email, display_name, bio, created_at, last_login_at FROM users WHERE id=?",
                    (uid,), one=True)
    data = {"format": "qorlith-export-v1", "exported_at": utc_str(), "user": user}
    for table, col in EXPORT_TABLES:
        data[table] = db.query("SELECT * FROM %s WHERE %s=?" % (table, col), (uid,))
    task_ids = [t["id"] for t in data["tasks"]]
    goal_ids = [x["id"] for x in data["goals"]]
    quest_ids = [x["id"] for x in data["quests"]]

    def child(table, col, ids):
        if not ids:
            return []
        marks = ",".join("?" * len(ids))
        return db.query("SELECT * FROM %s WHERE %s IN (%s)" % (table, col, marks), ids)

    data["task_subtasks"] = child("task_subtasks", "task_id", task_ids)
    data["task_tags"] = child("task_tags", "task_id", task_ids)
    data["task_dependencies"] = child("task_dependencies", "task_id", task_ids)
    data["goal_milestones"] = child("goal_milestones", "goal_id", goal_ids)
    data["quest_steps"] = child("quest_steps", "quest_id", quest_ids)
    return data


def delete_user(uid):
    """Permanently delete an account. A backup is taken first."""
    conn = db.get_db()
    try:
        db.backup_database(conn, current_app.config["BACKUP_DIR"], current_app.config.get("BACKUP_KEEP", 14),
                           label="pre-account-delete")
    except Exception as exc:
        current_app.logger.warning("backup before delete failed: %s", exc)
    user = db.query("SELECT avatar_path FROM users WHERE id=?", (uid,), one=True)
    with db.tx():
        db.execute("DELETE FROM users WHERE id=?", (uid,))
    if user and user.get("avatar_path"):
        path = os.path.join(current_app.config["UPLOAD_DIR"], "avatars", os.path.basename(user["avatar_path"]))
        if os.path.exists(path):
            os.remove(path)
