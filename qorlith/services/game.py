"""QORLITH game engine — XP, levels, skills, achievements, quests, world.

Every reward goes through ``ensure_xp`` / ``ensure_skill``: they compare the
*net* amount already granted for a ``ref_key`` with the amount that should be
granted now, and insert only the difference into an append-only ledger.

* Completing twice (double click / replayed request)  -> second delta is 0.
* Uncompleting -> a negative correction row; re-completing -> +amount again,
  so toggling can never farm XP.
* Deleting an entity never touches its ledger rows (history is preserved).

All callers run inside ``db.tx()`` (BEGIN IMMEDIATE) so checks are atomic.
"""
import json
import math
from datetime import date, datetime, timedelta

from flask import g

from .. import db
from ..jalali import (fa_digits, get_tz, jalali_month_bounds, jalali_month_length, local_now,
                      local_today, parse_date, to_gregorian, to_jalali, utc_str, week_start)

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
XP_DEFAULTS = {
    "task_easy": 10, "task_medium": 25, "task_hard": 50,
    "goal": 150, "milestone": 15, "quest_special": 100,
    "habit": 5, "journal": 5, "focus_per_25": 15,
    "task_daily_cap": 400, "focus_daily_cap": 150, "quest_daily_cap": 400,
}
XP_LIMITS = {
    "task_easy": (0, 100), "task_medium": (0, 200), "task_hard": (0, 400),
    "goal": (0, 1000), "milestone": (0, 200), "quest_special": (0, 500),
    "habit": (0, 50), "journal": (0, 50), "focus_per_25": (0, 100),
    "task_daily_cap": (0, 3000), "focus_daily_cap": (0, 1000), "quest_daily_cap": (0, 3000),
}
QUEST_XP_MAX = {"easy": 60, "medium": 120, "hard": 250, "epic": 600}
DIFF_SKILL_POINTS = {"easy": 2, "medium": 5, "hard": 10}
NOTIFY_DEFAULTS = {
    "reminder": True, "deadline": True, "quest": True, "xp": False, "level": True,
    "achievement": True, "habit": True, "challenge": True, "weekly": True, "browser": False,
}
MIN_FOCUS_XP_MIN = 10


def uid():
    return g.user["id"]


def tz_name():
    return (g.get("settings") or {}).get("timezone") or "Asia/Tehran"


def today():
    return local_today(tz_name())


def today_str():
    return today().isoformat()


def settings():
    return g.get("settings") or {}


def xp_config(s=None):
    s = s if s is not None else settings()
    custom = db.jloads(s.get("xp_config"), {}) or {}
    cfg = dict(XP_DEFAULTS)
    for key, (lo, hi) in XP_LIMITS.items():
        if key in custom:
            try:
                cfg[key] = max(lo, min(hi, int(custom[key])))
            except (TypeError, ValueError):
                pass
    return cfg


def notify_prefs(s=None):
    s = s if s is not None else settings()
    prefs = dict(NOTIFY_DEFAULTS)
    prefs.update({k: bool(v) for k, v in (db.jloads(s.get("notify_prefs"), {}) or {}).items() if k in NOTIFY_DEFAULTS})
    return prefs


def emit(event):
    if "events" not in g:
        g.events = []
    g.events.append(event)


# ---------------------------------------------------------------------------
# Levels
# ---------------------------------------------------------------------------

def level_params(s=None):
    s = s if s is not None else settings()
    base = max(20, min(1000, int(s.get("level_base") or 100)))
    exp = max(1.0, min(2.5, float(s.get("level_exp") or 1.5)))
    return base, exp


def xp_to_next(level, base, exp):
    """XP needed to go from ``level`` to ``level + 1`` (grows with level)."""
    return int(round(base * (level ** exp)))


def level_info(total_xp, s=None):
    base, exp = level_params(s)
    total = max(0, int(total_xp))
    level, floor_xp = 1, 0
    while level < 999:
        need = xp_to_next(level, base, exp)
        if total < floor_xp + need:
            break
        floor_xp += need
        level += 1
    need = xp_to_next(level, base, exp)
    into = total - floor_xp
    return {
        "level": level, "total_xp": total, "level_floor": floor_xp,
        "xp_into_level": into, "xp_for_next": need,
        "progress": round(100.0 * into / need, 1) if need else 0,
    }


def total_xp(user_id=None):
    return int(db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=?",
                         (user_id or uid(),)))


# ---------------------------------------------------------------------------
# Ledger primitives
# ---------------------------------------------------------------------------

def notify(ntype, title, body="", link="", dedupe=None, user_id=None, force=False):
    prefs = notify_prefs()
    if not force and not prefs.get(ntype, True):
        return None
    conn = db.get_db()
    cur = conn.execute(
        "INSERT OR IGNORE INTO notifications(user_id, ntype, title, body, link, dedupe_key, created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (user_id or uid(), ntype, title[:200], body[:500], link[:200], dedupe, utc_str()),
    )
    return cur.lastrowid if cur.rowcount else None


def log_activity(action, entity_type, entity_id=None, detail=""):
    db.execute(
        "INSERT INTO activity_logs(user_id, action, entity_type, entity_id, detail, local_date, created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (uid(), action, entity_type, entity_id, str(detail)[:300], today_str(), utc_str()),
    )


def net_xp(ref_key):
    return int(db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND ref_key=?",
                         (uid(), ref_key)))


def ensure_xp(ref_key, target, source_type, reason, check=True):
    """Make the net XP granted for ``ref_key`` equal ``target``."""
    target = max(0, int(target))
    delta = target - net_xp(ref_key)
    if delta == 0:
        return 0
    db.execute(
        "INSERT INTO xp_transactions(user_id, amount, source_type, ref_key, reason, local_date, created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (uid(), delta, source_type, ref_key, reason if delta > 0 else "اصلاح: " + reason, today_str(), utc_str()),
    )
    emit({"type": "xp", "amount": delta, "reason": reason})
    if delta > 0 and notify_prefs().get("xp"):
        notify("xp", "+%s XP" % fa_digits(delta), reason)
    if check:
        check_level()
    return delta


def xp_today(source_type):
    return int(db.scalar(
        "SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND source_type=? AND local_date=?",
        (uid(), source_type, today_str())))


def capped(amount, source_type, cap_key, ref_key):
    """Apply a daily cap to a *new* grant (existing grants are kept as-is)."""
    if net_xp(ref_key) > 0:
        return net_xp(ref_key)
    cap = xp_config()[cap_key]
    room = max(0, cap - xp_today(source_type))
    return min(amount, room)


def ensure_skill(skill_key, ref_key, target):
    if not skill_key:
        return 0
    target = max(0, int(target))
    full_ref = "%s#%s" % (ref_key, skill_key)
    current = int(db.scalar(
        "SELECT COALESCE(SUM(amount),0) FROM skill_transactions WHERE user_id=? AND ref_key=?",
        (uid(), full_ref)))
    delta = target - current
    if delta == 0:
        return 0
    if not db.scalar("SELECT 1 FROM skills WHERE key=?", (skill_key,), default=None):
        return 0
    db.execute(
        "INSERT INTO skill_transactions(user_id, skill_key, amount, ref_key, local_date, created_at) VALUES (?,?,?,?,?,?)",
        (uid(), skill_key, delta, full_ref, today_str(), utc_str()))
    db.execute(
        "INSERT INTO user_skills(user_id, skill_key, points, updated_at) VALUES (?,?,?,?) "
        "ON CONFLICT(user_id, skill_key) DO UPDATE SET points=MAX(0, points + excluded.points), updated_at=excluded.updated_at",
        (uid(), skill_key, delta, utc_str()))
    if delta > 0:
        emit({"type": "skill", "skill": skill_key, "amount": delta})
    return delta


def skill_level(points):
    return int(math.sqrt(max(0, points) / 20.0))


def category_skill(category_id):
    if not category_id:
        return None
    return db.scalar("SELECT skill_key FROM categories WHERE id=? AND user_id=?", (category_id, uid()), default=None)


# ---------------------------------------------------------------------------
# Level-ups and rewards
# ---------------------------------------------------------------------------

def check_level():
    total = total_xp()
    info = level_info(total)
    top = int(db.scalar("SELECT COALESCE(MAX(level),1) FROM user_levels WHERE user_id=?", (uid(),), default=1))
    if info["level"] > top:
        for lvl in range(top + 1, info["level"] + 1):
            db.execute("INSERT OR IGNORE INTO user_levels(user_id, level, reached_at, total_xp) VALUES (?,?,?,?)",
                       (uid(), lvl, utc_str(), total))
        emit({"type": "level_up", "level": info["level"]})
        notify("level", "LEVEL UP — سطح %s" % fa_digits(info["level"]), "به سطح جدید رسیدی. پاداش‌های تازه را ببین.",
               "/profile", dedupe="level:%d" % info["level"])
        log_activity("level_up", "user", uid(), info["level"])
    unlock_rewards(max(info["level"], top))
    return info


def unlock_rewards(level):
    rows = db.query(
        "SELECT r.* FROM rewards r WHERE r.unlock_type='level' AND CAST(r.unlock_value AS INTEGER) <= ? "
        "AND r.id NOT IN (SELECT reward_id FROM user_rewards WHERE user_id=?)", (level, uid()))
    for r in rows:
        db.execute("INSERT OR IGNORE INTO user_rewards(user_id, reward_id, unlocked_at) VALUES (?,?,?)",
                   (uid(), r["id"], utc_str()))
        if int(r["unlock_value"]) > 1:
            emit({"type": "reward", "name": r["name_fa"], "kind": r["kind"]})


# ---------------------------------------------------------------------------
# Habits & streaks (local dates, respects scheduled weekdays, never punishes)
# ---------------------------------------------------------------------------

def habit_scheduled(habit, d):
    return str(d.weekday()) in (habit.get("weekdays") or "0123456")


def habit_done_dates(habit_id, since=None):
    sql = ("SELECT l.log_date FROM habit_logs l JOIN habits h ON h.id=l.habit_id "
           "WHERE l.habit_id=? AND l.value >= h.target_value")
    params = [habit_id]
    if since:
        sql += " AND l.log_date >= ?"
        params.append(since)
    return {r["log_date"] for r in db.query(sql, params)}


def habit_streaks(habit, done=None, ref_day=None):
    """Return (current, best). Today not done yet does not break the streak."""
    done = done if done is not None else habit_done_dates(habit["id"])
    ref_day = ref_day or today()
    created = parse_date((habit.get("created_at") or "")[:10]) or ref_day
    first = min([parse_date(x) for x in done] + [created]) if done else created
    # current
    current = 0
    d = ref_day
    if habit_scheduled(habit, d) and d.isoformat() not in done:
        d -= timedelta(days=1)
    guard = 0
    while d >= first and guard < 3700:
        guard += 1
        if not habit_scheduled(habit, d):
            d -= timedelta(days=1)
            continue
        if d.isoformat() in done:
            current += 1
            d -= timedelta(days=1)
        else:
            break
    # best
    best, run = 0, 0
    d = first
    guard = 0
    while d <= ref_day and guard < 3700:
        guard += 1
        if habit_scheduled(habit, d):
            if d.isoformat() in done:
                run += 1
                best = max(best, run)
            elif d != ref_day:
                run = 0
        d += timedelta(days=1)
    return current, max(best, current)


def best_current_streak():
    best = 0
    for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active'", (uid(),)):
        best = max(best, habit_streaks(h)[0])
    return best


def perfect_days_run():
    """Longest run (last 60 days) of days where every scheduled habit was done."""
    habits = db.query("SELECT * FROM habits WHERE user_id=? AND status!='archived'", (uid(),))
    if not habits:
        return 0
    start = today() - timedelta(days=60)
    done = {h["id"]: habit_done_dates(h["id"], start.isoformat()) for h in habits}
    best = run = 0
    d = start
    while d <= today():
        sched = [h for h in habits if habit_scheduled(h, d) and (h["created_at"] or "")[:10] <= d.isoformat()]
        if sched and all(d.isoformat() in done[h["id"]] for h in sched):
            run += 1
            best = max(best, run)
        elif sched and d != today():
            run = 0
        d += timedelta(days=1)
    return best


def sync_habit_log(habit, log_date):
    """XP + skill for a habit day, granted only for today/yesterday (no backfill farming)."""
    ref = "habit:%d:%s" % (habit["id"], log_date)
    val = db.scalar("SELECT value FROM habit_logs WHERE habit_id=? AND log_date=?", (habit["id"], log_date), default=None)
    met = val is not None and float(val) >= float(habit["target_value"])
    fresh = parse_date(log_date) and parse_date(log_date) >= today() - timedelta(days=1)
    if met and fresh:
        ensure_xp(ref, xp_config()["habit"], "habit", "عادت: " + habit["title"])
        ensure_skill(category_skill(habit.get("category_id")), ref, 3)
        ensure_skill("consistency", ref, 1)
    elif not met:
        ensure_xp(ref, 0, "habit", "عادت: " + habit["title"])
        ensure_skill(category_skill(habit.get("category_id")), ref, 0)
        ensure_skill("consistency", ref, 0)
    after_activity()


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------

def sync_task(task):
    """Called after any status change. Idempotent."""
    ref = "task:%d" % task["id"]
    completed = task["status"] == "completed" or (task["status"] == "archived" and task.get("completed_at"))
    diff = task.get("difficulty") or "medium"
    cfg = xp_config()
    if completed:
        amount = capped(cfg.get("task_" + diff, 25), "task", "task_daily_cap", ref)
        ensure_xp(ref, amount, "task", "مأموریت: " + task["title"])
        ensure_skill(category_skill(task.get("category_id")), ref, DIFF_SKILL_POINTS.get(diff, 5))
        on_time = True
        if task.get("deadline"):
            on_time = (task.get("completed_date") or today_str()) <= task["deadline"][:10]
        ensure_skill("time_management", ref, 2 if (task.get("deadline") and on_time) else 0)
        subs = db.scalar("SELECT COUNT(*) FROM task_subtasks WHERE task_id=?", (task["id"],))
        ensure_skill("organization", ref, 1 if subs >= 2 else 0)
        ensure_skill("routine", ref, 2 if task.get("recurrence", "none") != "none" else 0)
        if diff == "hard":
            ensure_skill("deep_work", ref, 3)
    else:
        ensure_xp(ref, 0, "task", "مأموریت: " + task["title"])
        for sk in (category_skill(task.get("category_id")), "time_management", "organization", "routine", "deep_work"):
            ensure_skill(sk, ref, 0)
    if task.get("quest_id"):
        recompute_quest(task["quest_id"])
    after_activity()


def mark_task_time_flags(task):
    hour = local_now(tz_name()).hour
    if hour < 7 and hour >= 4:
        log_activity("early_completion", "task", task["id"])
    elif hour >= 23 or hour < 4:
        log_activity("night_completion", "task", task["id"])


# ---------------------------------------------------------------------------
# Quests
# ---------------------------------------------------------------------------

def quest_items(quest):
    steps = db.query("SELECT done FROM quest_steps WHERE quest_id=?", (quest["id"],))
    tasks = db.query("SELECT status, completed_at FROM tasks WHERE quest_id=? AND user_id=? "
                     "AND NOT (status='archived' AND completed_at IS NULL)", (quest["id"], uid()))
    children = db.query("SELECT status FROM quests WHERE parent_id=? AND user_id=?", (quest["id"], uid()))
    total = len(steps) + len(tasks) + len(children)
    done = (sum(1 for s in steps if s["done"]) + sum(1 for t in tasks if t["completed_at"])
            + sum(1 for c in children if c["status"] == "completed"))
    return done, total


def quest_xp(quest):
    if quest.get("is_system"):
        return int(quest["xp_reward"])
    return max(0, min(int(quest["xp_reward"] or 0), QUEST_XP_MAX.get(quest.get("difficulty"), 120)))


def set_quest_completed(quest, completed):
    ref = "quest:%d" % quest["id"]
    if completed:
        if quest.get("prereq_id"):
            pre = db.query("SELECT status FROM quests WHERE id=? AND user_id=?", (quest["prereq_id"], uid()), one=True)
            if pre and pre["status"] != "completed":
                return False
        if quest["status"] != "completed":
            db.execute("UPDATE quests SET status='completed', progress=100, completed_at=?, updated_at=? WHERE id=?",
                       (utc_str(), utc_str(), quest["id"]))
            log_activity("quest_complete", "quest", quest["id"], quest["title"])
            emit({"type": "quest_complete", "title": quest["title"], "qtype": quest["qtype"]})
            notify("quest", "QUEST COMPLETE", quest["title"], "/quests", dedupe="quest:%d:%s" % (quest["id"], today_str()))
        amount = quest_xp(quest)
        if not quest.get("is_system"):
            amount = capped(amount, "quest", "quest_daily_cap", ref)
        ensure_xp(ref, amount, "quest", "Quest: " + quest["title"])
        ensure_skill("project_completion", ref, 20 if quest["qtype"] == "epic" else 5)
        ensure_skill(category_skill(quest.get("category_id")), ref, 5)
    else:
        if quest["status"] == "completed":
            db.execute("UPDATE quests SET status='active', completed_at=NULL, updated_at=? WHERE id=?",
                       (utc_str(), quest["id"]))
            log_activity("quest_reopen", "quest", quest["id"], quest["title"])
        ensure_xp(ref, 0, "quest", "Quest: " + quest["title"])
        ensure_skill("project_completion", ref, 0)
        ensure_skill(category_skill(quest.get("category_id")), ref, 0)
    if quest.get("parent_id"):
        recompute_quest(quest["parent_id"])
    return True


def recompute_quest(quest_id, _depth=0):
    if _depth > 8:
        return
    quest = db.query("SELECT * FROM quests WHERE id=? AND user_id=?", (quest_id, uid()), one=True)
    if not quest or quest["is_system"] or quest["status"] in ("abandoned", "expired"):
        return
    done, total = quest_items(quest)
    if total == 0:
        return
    progress = int(round(100.0 * done / total))
    db.execute("UPDATE quests SET progress=?, updated_at=? WHERE id=?", (progress, utc_str(), quest_id))
    if done == total and quest["status"] != "completed":
        set_quest_completed(quest, True)
    elif done < total and quest["status"] == "completed":
        set_quest_completed(quest, False)
    if quest.get("goal_id"):
        pass  # goal progress is computed on read


# --- system (auto) quests ---------------------------------------------------

def period_bounds(kind, d=None):
    d = d or today()
    if kind == "daily":
        return d, d, "d:" + d.isoformat()
    if kind == "weekly":
        s = week_start(d)
        return s, s + timedelta(days=6), "w:" + s.isoformat()
    s, e = jalali_month_bounds(d)
    jy, jm, _ = to_jalali(d.year, d.month, d.day)
    return s, e, "m:%d-%02d" % (jy, jm)


def metric_in_range(objective, start, end):
    s, e = start.isoformat(), end.isoformat()
    if objective == "tasks":
        return int(db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_date BETWEEN ? AND ?", (uid(), s, e)))
    if objective == "focus":
        return int(db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' "
                             "AND local_date BETWEEN ? AND ?", (uid(), s, e)))
    if objective == "habits":
        return int(db.scalar("SELECT COUNT(*) FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.user_id=? "
                             "AND l.value >= h.target_value AND l.log_date BETWEEN ? AND ?", (uid(), s, e)))
    if objective == "journal":
        return int(db.scalar("SELECT COUNT(DISTINCT entry_date) FROM journal_entries WHERE user_id=? "
                             "AND entry_date BETWEEN ? AND ?", (uid(), s, e)))
    return 0


def _system_templates(kind, d):
    if kind == "daily":
        n_habits = sum(1 for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active'", (uid(),))
                       if habit_scheduled(h, d))
        items = [("tasks", 3, 30, "سه مأموریت امروز را کامل کن", "easy"),
                 ("focus", 25, 25, "۲۵ دقیقه تمرکز عمیق ثبت کن", "easy")]
        if n_habits:
            items.append(("habits", n_habits, 25, "همه عادت‌های امروز را انجام بده", "medium"))
        else:
            items.append(("journal", 1, 15, "یک یادداشت در ژورنال بنویس", "easy"))
        return items
    if kind == "weekly":
        return [("tasks", 15, 120, "۱۵ مأموریت در این هفته", "medium"),
                ("focus", 240, 120, "۴ ساعت تمرکز در این هفته", "medium"),
                ("habits", 20, 100, "۲۰ بار عادت‌ها را ثبت کن", "medium")]
    return [("tasks", 50, 300, "چالش ماه: ۵۰ مأموریت", "hard"),
            ("focus", 900, 300, "چالش ماه: ۱۵ ساعت تمرکز", "hard")]


def ensure_system_quests():
    d = today()
    now = utc_str()
    db.execute("UPDATE quests SET status='expired', updated_at=? WHERE user_id=? AND is_system=1 "
               "AND status='active' AND deadline < ?", (now, uid(), d.isoformat()))
    for kind, qtype in (("daily", "daily"), ("weekly", "weekly"), ("monthly", "monthly")):
        start, end, key = period_bounds(kind, d)
        exists = db.scalar("SELECT COUNT(*) FROM quests WHERE user_id=? AND is_system=1 AND period_key=?", (uid(), key))
        if exists:
            continue
        for objective, target, xp, title, diff in _system_templates(kind, d):
            db.execute(
                "INSERT OR IGNORE INTO quests(user_id, title, description, qtype, difficulty, start_date, deadline, xp_reward, "
                "status, objective, objective_target, period_key, is_system, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?,1,?,?)",
                (uid(), title, "مأموریت خودکار سیستم — با فعالیت واقعی پیش می‌رود.", qtype, diff,
                 start.isoformat(), end.isoformat(), xp, objective, target, key, now, now))
        if kind in ("weekly", "monthly"):
            notify("challenge", "چالش جدید شروع شد", "مأموریت‌های %s جدید فعال شدند." % ("هفتگی" if kind == "weekly" else "ماهانه"),
                   "/quests", dedupe="challenge:" + key)
    recompute_system_quests()


def recompute_system_quests():
    d = today().isoformat()
    rows = db.query("SELECT * FROM quests WHERE user_id=? AND is_system=1 AND status IN ('active','completed') "
                    "AND deadline >= ?", (uid(), d))
    for q in rows:
        value = metric_in_range(q["objective"], parse_date(q["start_date"]), parse_date(q["deadline"]))
        target = max(1, int(q["objective_target"] or 1))
        progress = min(100, int(100.0 * value / target))
        if progress != q["progress"]:
            db.execute("UPDATE quests SET progress=? WHERE id=?", (progress, q["id"]))
        if value >= target and q["status"] != "completed":
            set_quest_completed(q, True)
        elif value < target and q["status"] == "completed":
            set_quest_completed(q, False)


# ---------------------------------------------------------------------------
# Goals
# ---------------------------------------------------------------------------

def goal_progress(goal):
    if goal["progress_mode"] == "manual":
        return int(goal["manual_progress"] or 0), None
    ms = db.query("SELECT done FROM goal_milestones WHERE goal_id=?", (goal["id"],))
    tasks = db.query("SELECT completed_at FROM tasks WHERE goal_id=? AND user_id=? "
                     "AND NOT (status='archived' AND completed_at IS NULL)", (goal["id"], uid()))
    quests = db.query("SELECT status FROM quests WHERE goal_id=? AND user_id=? AND status!='abandoned'", (goal["id"], uid()))
    total = len(ms) + len(tasks) + len(quests)
    done = sum(m["done"] for m in ms) + sum(1 for t in tasks if t["completed_at"]) + sum(1 for q in quests if q["status"] == "completed")
    if goal["status"] == "completed":
        return 100, (done, total)
    return (int(round(100.0 * done / total)) if total else 0), (done, total)


def set_goal_completed(goal, completed):
    ref = "goal:%d" % goal["id"]
    sk = category_skill(goal.get("category_id"))
    if completed:
        ensure_xp(ref, xp_config()["goal"], "goal", "هدف: " + goal["title"])
        ensure_skill(sk, ref, 20)
        ensure_skill("project_completion", ref, 15)
        if goal["status"] != "completed":
            emit({"type": "goal_complete", "title": goal["title"]})
            log_activity("goal_complete", "goal", goal["id"], goal["title"])
    else:
        ensure_xp(ref, 0, "goal", "هدف: " + goal["title"])
        ensure_skill(sk, ref, 0)
        ensure_skill("project_completion", ref, 0)
    after_activity()


def sync_milestone(goal, milestone):
    ref = "milestone:%d" % milestone["id"]
    if milestone["done"]:
        ensure_xp(ref, xp_config()["milestone"], "goal", "مرحله هدف: " + milestone["title"])
        ensure_skill("project_completion", ref, 3)
    else:
        ensure_xp(ref, 0, "goal", "مرحله هدف: " + milestone["title"])
        ensure_skill("project_completion", ref, 0)
    after_activity()


# ---------------------------------------------------------------------------
# Focus & journal
# ---------------------------------------------------------------------------

def focus_xp_for(minutes):
    if minutes < MIN_FOCUS_XP_MIN:
        return 0
    return int(round(minutes / 25.0 * xp_config()["focus_per_25"]))


def sync_focus(session_row):
    ref = "focus:%d" % session_row["id"]
    awarded = 0
    if session_row["status"] == "completed":
        amount = capped(focus_xp_for(session_row["actual_min"]), "focus", "focus_daily_cap", ref)
        ensure_xp(ref, amount, "focus", "جلسه تمرکز %s دقیقه‌ای" % fa_digits(session_row["actual_min"]))
        awarded = net_xp(ref)
        m = session_row["actual_min"]
        ensure_skill("focus", ref, max(1, m // 10))
        ensure_skill("deep_work", ref, m // 15 if m >= 45 else 0)
        ensure_skill("self_control", ref, 2 if session_row["paused_sec"] < 60 else 0)
        if session_row.get("task_id"):
            t = db.query("SELECT category_id FROM tasks WHERE id=? AND user_id=?", (session_row["task_id"], uid()), one=True)
            if t:
                ensure_skill(category_skill(t["category_id"]), ref, max(1, m // 25))
    after_activity()
    return awarded


def sync_journal_day(entry_date):
    ref = "journal:%s" % entry_date
    has = db.scalar("SELECT COUNT(*) FROM journal_entries WHERE user_id=? AND entry_date=?", (uid(), entry_date))
    fresh = parse_date(entry_date) and parse_date(entry_date) >= today() - timedelta(days=1)
    if has and fresh:
        ensure_xp(ref, xp_config()["journal"], "journal", "ثبت ژورنال روزانه")
        ensure_skill("consistency", ref, 1)
    elif not has:
        ensure_xp(ref, 0, "journal", "ثبت ژورنال روزانه")
        ensure_skill("consistency", ref, 0)
    after_activity()


# ---------------------------------------------------------------------------
# Achievements & metrics
# ---------------------------------------------------------------------------

def metric(name, value_hint=None, cache=None):
    cache = cache if cache is not None else {}
    if name in cache:
        return cache[name]
    u = uid()
    if name == "tasks_completed":
        v = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_at IS NOT NULL", (u,))
    elif name in ("early_completions", "night_completions"):
        action = "early_completion" if name.startswith("early") else "night_completion"
        v = db.scalar("SELECT COUNT(DISTINCT entity_id) FROM activity_logs a JOIN tasks t ON t.id=a.entity_id "
                      "WHERE a.user_id=? AND a.action=? AND t.completed_at IS NOT NULL", (u, action))
    elif name == "habit_streak":
        v = 0
        for h in db.query("SELECT * FROM habits WHERE user_id=?", (u,)):
            v = max(v, habit_streaks(h)[1])
    elif name == "focus_sessions":
        v = db.scalar("SELECT COUNT(*) FROM focus_sessions WHERE user_id=? AND status='completed'", (u,))
    elif name == "focus_long_session":
        v = db.scalar("SELECT COALESCE(MAX(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed'", (u,))
    elif name == "focus_minutes":
        v = db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed'", (u,))
    elif name.startswith("skill:"):
        v = db.scalar("SELECT COALESCE(points,0) FROM user_skills WHERE user_id=? AND skill_key=?", (u, name[6:]))
    elif name.startswith("branch:"):
        v = db.scalar("SELECT COALESCE(SUM(us.points),0) FROM user_skills us JOIN skills s ON s.key=us.skill_key "
                      "WHERE us.user_id=? AND s.branch_key=?", (u, name[7:]))
    elif name == "goals_completed":
        v = db.scalar("SELECT COUNT(*) FROM goals WHERE user_id=? AND status='completed'", (u,))
    elif name == "quests_completed":
        v = db.scalar("SELECT COUNT(*) FROM quests WHERE user_id=? AND status='completed'", (u,))
    elif name == "epic_quests":
        v = db.scalar("SELECT COUNT(*) FROM quests WHERE user_id=? AND status='completed' AND qtype='epic'", (u,))
    elif name == "journal_entries":
        v = db.scalar("SELECT COUNT(*) FROM journal_entries WHERE user_id=?", (u,))
    elif name == "habit_logs":
        v = db.scalar("SELECT COUNT(*) FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.user_id=? "
                      "AND l.value >= h.target_value", (u,))
    elif name == "level":
        v = level_info(total_xp())["level"]
    elif name == "perfect_week":
        v = perfect_days_run()
    elif name == "world_modules":
        v = sum(1 for m in world_state(cache)["modules"] if m["unlocked"])
    elif name == "current_streak":
        v = best_current_streak()
    else:
        v = 0
    cache[name] = int(v or 0)
    return cache[name]


def check_achievements():
    # Unlocking can grant XP -> level up -> unlock level achievements, so loop.
    for _ in range(4):
        if not _check_achievements_once():
            break


def _check_achievements_once():
    locked = db.query("SELECT * FROM achievements WHERE id NOT IN "
                      "(SELECT achievement_id FROM user_achievements WHERE user_id=?) ORDER BY sort", (uid(),))
    cache = {}
    unlocked_any = False
    for a in locked:
        if metric(a["condition_type"], a["condition_value"], cache) >= a["condition_value"]:
            db.execute("INSERT OR IGNORE INTO user_achievements(user_id, achievement_id, unlocked_at) VALUES (?,?,?)",
                       (uid(), a["id"], utc_str()))
            emit({"type": "achievement", "key": a["key"], "name": a["name"], "name_fa": a["name_fa"],
                  "description": a["description"], "icon": a["icon"], "rarity": a["rarity"], "xp": a["xp_reward"]})
            notify("achievement", "ACHIEVEMENT — " + a["name_fa"], a["description"], "/achievements",
                   dedupe="ach:" + a["key"])
            log_activity("achievement", "achievement", a["id"], a["key"])
            ensure_xp("ach:" + a["key"], a["xp_reward"], "achievement", "دستاورد: " + a["name_fa"], check=False)
            unlocked_any = True
    if unlocked_any:
        check_level()
    return unlocked_any


def after_activity():
    """Re-evaluate everything that depends on activity. Cheap enough for SQLite."""
    if g.get("_in_after"):
        return
    g._in_after = True
    try:
        recompute_system_quests()
        check_achievements()
        check_level()
    finally:
        g._in_after = False


# ---------------------------------------------------------------------------
# World progress — a research station that grows with real activity
# ---------------------------------------------------------------------------
WORLD_MODULES = [
    ("core", "هسته فرماندهی", "COMMAND CORE", "level", 1, "ایستگاه با اولین ورود فعال می‌شود."),
    ("habitat", "ماژول سکونت", "HABITAT", "level", 2, "به سطح ۲ برس."),
    ("solar", "آرایه خورشیدی", "SOLAR ARRAY", "current_streak", 3, "یک استریک ۳ روزه بساز."),
    ("comms", "برج ارتباطات", "COMMS TOWER", "quests_completed", 5, "۵ Quest کامل کن."),
    ("lab", "آزمایشگاه پژوهش", "RESEARCH LAB", "goals_completed", 1, "اولین هدف را کامل کن."),
    ("greenhouse", "گلخانه", "GREENHOUSE", "habit_logs", 30, "۳۰ بار عادت‌ها را ثبت کن."),
    ("observatory", "رصدخانه", "OBSERVATORY", "focus_minutes", 300, "۵ ساعت تمرکز ثبت کن."),
    ("archive", "بایگانی داده", "DATA ARCHIVE", "journal_entries", 10, "۱۰ یادداشت ژورنال بنویس."),
    ("training", "سالن تمرین", "TRAINING DECK", "branch:health", 60, "۶۰ امتیاز در شاخه سلامت."),
    ("reactor", "راکتور", "FUSION REACTOR", "level", 8, "به سطح ۸ برس."),
    ("shipyard", "اسکله فضایی", "SHIPYARD", "goals_completed", 3, "۳ هدف را کامل کن."),
    ("beacon", "فانوس عمیق", "DEEP BEACON", "level", 15, "به سطح ۱۵ برس."),
]


def world_state(cache=None):
    cache = cache if cache is not None else {}
    modules = []
    for key, name_fa, name, cond, val, hint in WORLD_MODULES:
        current = metric(cond, val, cache) if cond != "world_modules" else 0
        modules.append({"key": key, "name_fa": name_fa, "name": name, "condition": cond, "target": val,
                        "current": min(current, val), "unlocked": current >= val, "hint": hint,
                        "progress": min(100, int(100.0 * current / val)) if val else 100})
    unlocked = sum(1 for m in modules if m["unlocked"])
    decorations = [r["key"] for r in db.query(
        "SELECT a.key FROM user_achievements ua JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=?", (uid(),))]
    return {"modules": modules, "base_level": unlocked, "max_level": len(modules),
            "environment": int(100.0 * unlocked / len(modules)), "decorations": decorations}


# ---------------------------------------------------------------------------
# Character summary (used by top bar, dashboard, profile)
# ---------------------------------------------------------------------------

def character_summary():
    info = level_info(total_xp())
    completed_quests = db.scalar("SELECT COUNT(*) FROM quests WHERE user_id=? AND status='completed'", (uid(),))
    completed_tasks = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_at IS NOT NULL", (uid(),))
    ach = db.scalar("SELECT COUNT(*) FROM user_achievements WHERE user_id=?", (uid(),))
    ach_total = db.scalar("SELECT COUNT(*) FROM achievements")
    title = db.scalar("SELECT r.name_fa FROM user_rewards ur JOIN rewards r ON r.id=ur.reward_id WHERE ur.user_id=? "
                      "AND r.kind='title' ORDER BY CAST(r.unlock_value AS INTEGER) DESC LIMIT 1", (uid(),), default="تازه‌وارد")
    goals = db.query("SELECT * FROM goals WHERE user_id=? AND status IN ('active','completed')", (uid(),))
    overall = int(sum(goal_progress(gl)[0] for gl in goals) / len(goals)) if goals else 0
    return dict(info, completed_quests=completed_quests, completed_tasks=completed_tasks,
                streak=best_current_streak(), achievements=ach, achievements_total=ach_total,
                title=title, overall_progress=overall)
