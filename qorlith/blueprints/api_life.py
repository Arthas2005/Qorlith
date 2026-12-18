"""Goals, habits, quests and the Command Center dashboard API."""
from datetime import timedelta

from flask import Blueprint, abort, g, request

from .. import db
from ..jalali import jalali_month_bounds, parse_date, to_jalali, utc_str
from ..security import login_required
from ..services import game
from ..util import (ValidationError, boolean, choice, color, date_field, integer, number, ok, owned,
                    owned_id_or_none, payload, text, time_field)

bp = Blueprint("api_life", __name__, url_prefix="/api")

QTYPES = ("daily", "weekly", "monthly", "personal", "epic")
QDIFF = ("easy", "medium", "hard", "epic")


def _uid():
    return g.user["id"]


# ===========================================================================
# GOALS
# ===========================================================================
def _goal_out(goal, full=False):
    progress, counts = game.goal_progress(goal)
    goal["progress"] = progress
    goal["items_done"], goal["items_total"] = counts if counts else (None, None)
    goal["milestones"] = db.query("SELECT * FROM goal_milestones WHERE goal_id=? ORDER BY sort, id", (goal["id"],))
    goal["task_count"] = db.scalar("SELECT COUNT(*) FROM tasks WHERE goal_id=? AND user_id=?", (goal["id"], _uid()))
    goal["quest_count"] = db.scalar("SELECT COUNT(*) FROM quests WHERE goal_id=? AND user_id=?", (goal["id"], _uid()))
    if goal.get("category_id"):
        cat = db.query("SELECT name, color FROM categories WHERE id=?", (goal["category_id"],), one=True)
        goal["category_name"], goal["category_color"] = (cat["name"], cat["color"]) if cat else (None, None)
    today = game.today()
    if goal.get("start_date") and goal.get("target_date"):
        s, e = parse_date(goal["start_date"]), parse_date(goal["target_date"])
        span = max(1, (e - s).days)
        goal["time_progress"] = max(0, min(100, int(100.0 * (today - s).days / span)))
        goal["days_left"] = (e - today).days
    if full:
        goal["tasks"] = db.query("SELECT id, title, status, completed_at, scheduled_date, deadline, difficulty FROM tasks "
                                 "WHERE goal_id=? AND user_id=? ORDER BY completed_at IS NOT NULL, priority DESC", (goal["id"], _uid()))
        goal["quests"] = db.query("SELECT id, title, status, progress, qtype FROM quests WHERE goal_id=? AND user_id=?",
                                  (goal["id"], _uid()))
        goal["history"] = db.query("SELECT action, detail, created_at FROM activity_logs WHERE user_id=? AND "
                                   "((entity_type='goal' AND entity_id=?) OR (entity_type='milestone' AND detail LIKE ?)) "
                                   "ORDER BY id DESC LIMIT 30", (_uid(), goal["id"], "g%d:%%" % goal["id"]))
        goal["weekly"] = db.query("SELECT completed_date d, COUNT(*) n FROM tasks WHERE goal_id=? AND user_id=? AND completed_date "
                                  "IS NOT NULL GROUP BY completed_date ORDER BY completed_date", (goal["id"], _uid()))
        goal["xp_earned"] = game.net_xp("goal:%d" % goal["id"]) + int(db.scalar(
            "SELECT COALESCE(SUM(x.amount),0) FROM xp_transactions x WHERE x.user_id=? AND x.ref_key IN "
            "(SELECT 'milestone:' || id FROM goal_milestones WHERE goal_id=?)", (_uid(), goal["id"])))
    return goal


@bp.route("/goals")
@login_required
def list_goals():
    status = request.args.get("status")
    sql = "SELECT * FROM goals WHERE user_id=?"
    params = [_uid()]
    if status in ("active", "paused", "completed", "abandoned"):
        sql += " AND status=?"
        params.append(status)
    sql += " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END, target_date IS NULL, target_date"
    return ok([_goal_out(x) for x in db.query(sql, params)])


@bp.route("/goals/<int:gid>")
@login_required
def get_goal(gid):
    return ok(_goal_out(owned("goals", gid), full=True))


def _goal_fields(data, partial):
    f = {}
    has = lambda k: (k in data) or not partial  # noqa: E731
    if has("title"):
        f["title"] = text(data, "title", 160, required=True)
    if has("description"):
        f["description"] = text(data, "description", 3000)
    if has("notes"):
        f["notes"] = text(data, "notes", 5000)
    if has("category_id"):
        f["category_id"] = owned_id_or_none("categories", data.get("category_id"))
    if has("color"):
        f["color"] = color(data, "color")
    if has("start_date"):
        f["start_date"] = date_field(data, "start_date") or (None if partial else game.today_str())
    if has("target_date"):
        f["target_date"] = date_field(data, "target_date")
    if has("progress_mode"):
        f["progress_mode"] = choice(data, "progress_mode", ("auto", "manual"), default="auto")
    if "manual_progress" in data:
        f["manual_progress"] = integer(data, "manual_progress", 0, 100, default=0)
    if f.get("start_date") and f.get("target_date") and f["target_date"] < f["start_date"]:
        raise ValidationError("تاریخ هدف نمی‌تواند قبل از تاریخ شروع باشد.", "target_date")
    return f


@bp.route("/goals", methods=["POST"])
@login_required
def create_goal():
    data = payload()
    f = _goal_fields(data, partial=False)
    now = utc_str()
    with db.tx():
        cols = list(f) + ["user_id", "status", "created_at", "updated_at"]
        gid = db.execute("INSERT INTO goals(%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                         list(f.values()) + [_uid(), "active", now, now])
        for i, m in enumerate((data.get("milestones") or [])[:40]):
            title = str((m.get("title") if isinstance(m, dict) else m) or "").strip()[:200]
            due = date_field(m, "due_date") if isinstance(m, dict) else None
            if title:
                db.execute("INSERT INTO goal_milestones(goal_id, title, due_date, sort) VALUES (?,?,?,?)", (gid, title, due, i))
        game.log_activity("create", "goal", gid, f["title"])
    return ok(_goal_out(owned("goals", gid), True), 201)


@bp.route("/goals/<int:gid>", methods=["PATCH"])
@login_required
def update_goal(gid):
    data = payload()
    with db.tx():
        goal = owned("goals", gid)
        f = _goal_fields(data, partial=True)
        status = choice(data, "status", ("active", "paused", "completed", "abandoned")) if "status" in data else None
        if f:
            f["updated_at"] = utc_str()
            db.execute("UPDATE goals SET %s WHERE id=?" % ", ".join("%s=?" % k for k in f), list(f.values()) + [gid])
            game.log_activity("update", "goal", gid, goal["title"])
        if status and status != goal["status"]:
            _goal_status(goal, status)
    return ok(_goal_out(owned("goals", gid), True))


def _goal_status(goal, status):
    now = utc_str()
    completed = status == "completed"
    db.execute("UPDATE goals SET status=?, completed_at=?, updated_at=? WHERE id=?",
               (status, now if completed else None, now, goal["id"]))
    game.log_activity("status", "goal", goal["id"], status)
    game.set_goal_completed(goal, completed)


@bp.route("/goals/<int:gid>/complete", methods=["POST"])
@login_required
def complete_goal(gid):
    with db.tx():
        goal = owned("goals", gid)
        if goal["status"] != "completed":
            _goal_status(goal, "completed")
    return ok(_goal_out(owned("goals", gid), True))


@bp.route("/goals/<int:gid>", methods=["DELETE"])
@login_required
def delete_goal(gid):
    with db.tx():
        goal = owned("goals", gid)
        db.execute("DELETE FROM goals WHERE id=?", (gid,))
        game.log_activity("delete", "goal", gid, goal["title"])
    return ok({"deleted": gid})


@bp.route("/goals/<int:gid>/milestones", methods=["POST"])
@login_required
def add_milestone(gid):
    data = payload()
    with db.tx():
        owned("goals", gid)
        sort = db.scalar("SELECT COALESCE(MAX(sort),0)+1 FROM goal_milestones WHERE goal_id=?", (gid,))
        db.execute("INSERT INTO goal_milestones(goal_id, title, due_date, sort) VALUES (?,?,?,?)",
                   (gid, text(data, "title", 200, required=True), date_field(data, "due_date"), sort))
    return ok(_goal_out(owned("goals", gid), True), 201)


def _owned_milestone(mid):
    row = db.query("SELECT m.* FROM goal_milestones m JOIN goals g ON g.id=m.goal_id WHERE m.id=? AND g.user_id=?",
                   (mid, _uid()), one=True)
    if not row:
        abort(404)
    return row


@bp.route("/milestones/<int:mid>", methods=["PATCH"])
@login_required
def update_milestone(mid):
    data = payload()
    with db.tx():
        m = _owned_milestone(mid)
        goal = owned("goals", m["goal_id"])
        if "title" in data:
            db.execute("UPDATE goal_milestones SET title=? WHERE id=?", (text(data, "title", 200, required=True), mid))
        if "due_date" in data:
            db.execute("UPDATE goal_milestones SET due_date=? WHERE id=?", (date_field(data, "due_date"), mid))
        if "done" in data:
            done = 1 if boolean(data, "done") else 0
            if done != m["done"]:
                db.execute("UPDATE goal_milestones SET done=?, done_at=? WHERE id=?", (done, utc_str() if done else None, mid))
                game.log_activity("milestone_done" if done else "milestone_undo", "milestone", mid, "g%d:%s" % (goal["id"], m["title"]))
                game.sync_milestone(goal, dict(m, done=done))
    return ok(_goal_out(owned("goals", m["goal_id"]), True))


@bp.route("/milestones/<int:mid>", methods=["DELETE"])
@login_required
def delete_milestone(mid):
    with db.tx():
        m = _owned_milestone(mid)
        db.execute("DELETE FROM goal_milestones WHERE id=?", (mid,))
    return ok(_goal_out(owned("goals", m["goal_id"]), True))


@bp.route("/goals/<int:gid>/to-quests", methods=["POST"])
@login_required
def goal_to_quests(gid):
    """Turn a goal's open milestones into an Epic quest with a chained sub-quest each."""
    data = payload()
    if not boolean(data, "confirmed"):
        raise ValidationError("ایجاد گروهی نیاز به تأیید دارد.")
    with db.tx():
        goal = owned("goals", gid)
        ms = db.query("SELECT * FROM goal_milestones WHERE goal_id=? AND done=0 ORDER BY sort, id", (gid,))
        if not ms:
            raise ValidationError("این هدف مرحله باز ندارد. ابتدا چند مرحله اضافه کن.")
        now = utc_str()
        epic = db.execute(
            "INSERT INTO quests(user_id, title, description, qtype, difficulty, start_date, deadline, xp_reward, goal_id, "
            "category_id, created_at, updated_at) VALUES (?,?,?, 'epic', 'epic', ?,?,?,?,?,?,?)",
            (_uid(), "EPIC: " + goal["title"], goal["description"], game.today_str(), goal["target_date"], 300, gid,
             goal["category_id"], now, now))
        prev = None
        for m in ms:
            prev = db.execute(
                "INSERT INTO quests(user_id, title, qtype, difficulty, start_date, deadline, xp_reward, parent_id, prereq_id, "
                "goal_id, category_id, created_at, updated_at) VALUES (?,?, 'personal', 'medium', ?,?, 60, ?,?,?,?,?,?)",
                (_uid(), m["title"], game.today_str(), m["due_date"] or goal["target_date"], epic, prev, None,
                 goal["category_id"], now, now))
        game.log_activity("to_quests", "goal", gid, len(ms))
        game.recompute_quest(epic)
    return ok({"epic_id": epic, "count": len(ms)}, 201)


# ===========================================================================
# HABITS
# ===========================================================================
def _habit_out(h, full=False):
    today = game.today()
    since = (today - timedelta(days=400 if full else 40)).isoformat()
    logs = db.query("SELECT log_date, value, note FROM habit_logs WHERE habit_id=? AND log_date >= ? ORDER BY log_date",
                    (h["id"], since))
    done = {l["log_date"] for l in logs if l["value"] >= h["target_value"]}
    all_done = game.habit_done_dates(h["id"])
    h["streak"], h["best_streak"] = game.habit_streaks(h, all_done)
    h["today_log"] = next((l for l in logs if l["log_date"] == today.isoformat()), None)
    h["scheduled_today"] = game.habit_scheduled(h, today)
    h["last7"] = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        h["last7"].append({"date": d.isoformat(), "done": d.isoformat() in done, "scheduled": game.habit_scheduled(h, d)})
    ws = today - timedelta(days=(today.weekday() - 5) % 7)
    h["week_count"] = sum(1 for x in done if x >= ws.isoformat())
    sched30 = [today - timedelta(days=i) for i in range(30) if game.habit_scheduled(h, today - timedelta(days=i))
               and (today - timedelta(days=i)).isoformat() >= (h["created_at"] or "")[:10]]
    h["rate30"] = int(100.0 * sum(1 for d in sched30 if d.isoformat() in done) / len(sched30)) if sched30 else 0
    if full:
        h["logs"] = logs
        months = []
        for back in range(5, -1, -1):
            ref = today.replace(day=1) - timedelta(days=back * 30)
            s, e = jalali_month_bounds(ref)
            if months and months[-1]["start"] == s.isoformat():
                continue
            days = [s + timedelta(days=i) for i in range((e - s).days + 1) if s + timedelta(days=i) <= today]
            sched = [d for d in days if game.habit_scheduled(h, d)]
            jy, jm, _ = to_jalali(s.year, s.month, s.day)
            months.append({"start": s.isoformat(), "jy": jy, "jm": jm, "scheduled": len(sched),
                           "done": sum(1 for d in sched if d.isoformat() in done),
                           "total_value": sum(l["value"] for l in logs if s.isoformat() <= l["log_date"] <= e.isoformat())})
        h["months"] = months
    return h


@bp.route("/habits")
@login_required
def list_habits():
    status = request.args.get("status", "active")
    sql = "SELECT * FROM habits WHERE user_id=?"
    params = [_uid()]
    if status in ("active", "paused", "archived"):
        sql += " AND status=?"
        params.append(status)
    sql += " ORDER BY sort, id"
    return ok([_habit_out(h) for h in db.query(sql, params)])


@bp.route("/habits/<int:hid>")
@login_required
def get_habit(hid):
    return ok(_habit_out(owned("habits", hid), full=True))


def _habit_fields(data, partial):
    f = {}
    has = lambda k: (k in data) or not partial  # noqa: E731
    if has("title"):
        f["title"] = text(data, "title", 100, required=True)
    if has("description"):
        f["description"] = text(data, "description", 500)
    if has("icon"):
        f["icon"] = text(data, "icon", 20, default="bolt") or "bolt"
    if has("color"):
        f["color"] = color(data, "color")
    if has("category_id"):
        f["category_id"] = owned_id_or_none("categories", data.get("category_id"))
    if has("weekdays"):
        wd = "".join(sorted(set(ch for ch in str(data.get("weekdays", "0123456")) if ch in "0123456")))
        if not wd:
            raise ValidationError("حداقل یک روز هفته را انتخاب کن.", "weekdays")
        f["weekdays"] = wd
    if has("target_value"):
        f["target_value"] = number(data, "target_value", 0.1, 100000, default=1)
    if has("unit"):
        f["unit"] = text(data, "unit", 20)
    if has("weekly_target"):
        f["weekly_target"] = integer(data, "weekly_target", 1, 7)
    if has("reminder_time"):
        f["reminder_time"] = time_field(data, "reminder_time")
    if "status" in data:
        f["status"] = choice(data, "status", ("active", "paused", "archived"))
    return f


@bp.route("/habits", methods=["POST"])
@login_required
def create_habit():
    f = _habit_fields(payload(), partial=False)
    now = utc_str()
    with db.tx():
        f["sort"] = db.scalar("SELECT COALESCE(MAX(sort),0)+1 FROM habits WHERE user_id=?", (_uid(),))
        cols = list(f) + ["user_id", "created_at", "updated_at"]
        hid = db.execute("INSERT INTO habits(%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                         list(f.values()) + [_uid(), now, now])
        game.log_activity("create", "habit", hid, f["title"])
    return ok(_habit_out(owned("habits", hid)), 201)


@bp.route("/habits/<int:hid>", methods=["PATCH"])
@login_required
def update_habit(hid):
    f = _habit_fields(payload(), partial=True)
    with db.tx():
        h = owned("habits", hid)
        if f:
            f["updated_at"] = utc_str()
            db.execute("UPDATE habits SET %s WHERE id=?" % ", ".join("%s=?" % k for k in f), list(f.values()) + [hid])
            game.log_activity("update", "habit", hid, h["title"])
    return ok(_habit_out(owned("habits", hid)))


@bp.route("/habits/<int:hid>", methods=["DELETE"])
@login_required
def delete_habit(hid):
    with db.tx():
        h = owned("habits", hid)
        db.execute("DELETE FROM habits WHERE id=?", (hid,))
        game.log_activity("delete", "habit", hid, h["title"])
    return ok({"deleted": hid})


@bp.route("/habits/reorder", methods=["POST"])
@login_required
def reorder_habits():
    ids = payload().get("ids") or []
    with db.tx():
        for i, hid in enumerate(ids[:200]):
            db.execute("UPDATE habits SET sort=? WHERE id=? AND user_id=?", (i, int(hid), _uid()))
    return ok({"count": len(ids)})


@bp.route("/habits/<int:hid>/log", methods=["POST"])
@login_required
def log_habit(hid):
    """Upsert a log for a local date. value=0 / done=false removes it."""
    data = payload()
    with db.tx():
        h = owned("habits", hid)
        day = date_field(data, "date") or game.today_str()
        if day > game.today_str():
            raise ValidationError("نمی‌توان برای روزهای آینده ثبت انجام کرد.")
        if "done" in data and not boolean(data, "done"):
            value = 0
        else:
            value = number(data, "value", 0, 100000, default=h["target_value"])
        note = text(data, "note", 500)
        if value <= 0:
            db.execute("DELETE FROM habit_logs WHERE habit_id=? AND log_date=?", (hid, day))
            game.log_activity("habit_unlog", "habit", hid, day)
        else:
            db.execute("INSERT INTO habit_logs(habit_id, user_id, log_date, value, note, created_at) VALUES (?,?,?,?,?,?) "
                       "ON CONFLICT(habit_id, log_date) DO UPDATE SET value=excluded.value, note=excluded.note",
                       (hid, _uid(), day, value, note, utc_str()))
            game.log_activity("habit_log", "habit", hid, "%s:%s" % (day, value))
        game.sync_habit_log(h, day)
    return ok(_habit_out(owned("habits", hid)))


# ===========================================================================
# QUESTS
# ===========================================================================
def _quest_out(q, full=False):
    q["steps"] = db.query("SELECT * FROM quest_steps WHERE quest_id=? ORDER BY sort, id", (q["id"],))
    done, total = game.quest_items(q) if not q["is_system"] else (None, None)
    q["items_done"], q["items_total"] = done, total
    q["xp"] = game.quest_xp(q)
    q["xp_earned"] = game.net_xp("quest:%d" % q["id"])
    q["locked"] = False
    if q.get("prereq_id"):
        pre = db.query("SELECT id, title, status FROM quests WHERE id=? AND user_id=?", (q["prereq_id"], _uid()), one=True)
        q["prereq"] = pre
        q["locked"] = bool(pre and pre["status"] != "completed")
    q["children"] = db.query("SELECT id, title, status, progress, prereq_id FROM quests WHERE parent_id=? AND user_id=? ORDER BY id",
                             (q["id"], _uid()))
    if q["is_system"] and q["status"] in ("active", "completed"):
        q["metric"] = game.metric_in_range(q["objective"], parse_date(q["start_date"]), parse_date(q["deadline"]))
    if full:
        q["tasks"] = db.query("SELECT id, title, status, completed_at FROM tasks WHERE quest_id=? AND user_id=?", (q["id"], _uid()))
        q["history"] = db.query("SELECT action, detail, created_at FROM activity_logs WHERE user_id=? AND entity_type='quest' "
                                "AND entity_id=? ORDER BY id DESC LIMIT 20", (_uid(), q["id"]))
    return q


@bp.route("/quests")
@login_required
def list_quests():
    with db.tx():
        game.ensure_system_quests()
    a = request.args
    sql = "SELECT * FROM quests WHERE user_id=?"
    params = [_uid()]
    if a.get("status") in ("active", "completed", "abandoned", "expired"):
        sql += " AND status=?"
        params.append(a["status"])
    elif a.get("status") == "history":
        sql += " AND status IN ('completed','abandoned','expired')"
    if a.get("type") in QTYPES:
        sql += " AND qtype=?"
        params.append(a["type"])
    if a.get("parent") == "root":
        sql += " AND parent_id IS NULL"
    sql += " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'completed' THEN 1 ELSE 2 END, is_system DESC, deadline IS NULL, deadline, id DESC LIMIT ?"
    params.append(min(300, a.get("limit", 120, type=int)))
    rows = [_quest_out(q) for q in db.query(sql, params)]
    return ok({"items": rows, "events": g.get("events", [])})


@bp.route("/quests/<int:qid>")
@login_required
def get_quest(qid):
    return ok(_quest_out(owned("quests", qid), full=True))


def _quest_fields(data, partial):
    f = {}
    has = lambda k: (k in data) or not partial  # noqa: E731
    if has("title"):
        f["title"] = text(data, "title", 160, required=True)
    if has("description"):
        f["description"] = text(data, "description", 3000)
    if has("qtype"):
        f["qtype"] = choice(data, "qtype", QTYPES, default="personal")
    if has("difficulty"):
        f["difficulty"] = choice(data, "difficulty", QDIFF, default="medium")
    if has("start_date"):
        f["start_date"] = date_field(data, "start_date") or (None if partial else game.today_str())
    if has("deadline"):
        f["deadline"] = date_field(data, "deadline")
    if has("xp_reward"):
        diff = f.get("difficulty") or data.get("difficulty") or "medium"
        cap = game.QUEST_XP_MAX.get(diff, 120)
        f["xp_reward"] = integer(data, "xp_reward", 0, 600, default=min(cap, game.xp_config()["quest_special"]))
        f["xp_reward"] = min(f["xp_reward"], cap)
    if has("goal_id"):
        f["goal_id"] = owned_id_or_none("goals", data.get("goal_id"))
    if has("category_id"):
        f["category_id"] = owned_id_or_none("categories", data.get("category_id"))
    if has("parent_id"):
        f["parent_id"] = owned_id_or_none("quests", data.get("parent_id"))
    if has("prereq_id"):
        f["prereq_id"] = owned_id_or_none("quests", data.get("prereq_id"))
    return f


@bp.route("/quests", methods=["POST"])
@login_required
def create_quest():
    data = payload()
    f = _quest_fields(data, partial=False)
    now = utc_str()
    with db.tx():
        cols = list(f) + ["user_id", "created_at", "updated_at"]
        qid = db.execute("INSERT INTO quests(%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                         list(f.values()) + [_uid(), now, now])
        for i, s in enumerate((data.get("steps") or [])[:50]):
            title = str((s.get("title") if isinstance(s, dict) else s) or "").strip()[:200]
            if title:
                db.execute("INSERT INTO quest_steps(quest_id, title, sort) VALUES (?,?,?)", (qid, title, i))
        game.log_activity("create", "quest", qid, f["title"])
        if f.get("parent_id"):
            game.recompute_quest(f["parent_id"])
    return ok(_quest_out(owned("quests", qid), True), 201)


@bp.route("/quests/<int:qid>", methods=["PATCH"])
@login_required
def update_quest(qid):
    data = payload()
    with db.tx():
        q = owned("quests", qid)
        if q["is_system"]:
            raise ValidationError("مأموریت‌های سیستمی قابل ویرایش نیستند.")
        f = _quest_fields(data, partial=True)
        if f.get("prereq_id") == qid or f.get("parent_id") == qid:
            raise ValidationError("یک Quest نمی‌تواند پیش‌نیاز یا والد خودش باشد.")
        if f:
            f["updated_at"] = utc_str()
            db.execute("UPDATE quests SET %s WHERE id=?" % ", ".join("%s=?" % k for k in f), list(f.values()) + [qid])
            game.log_activity("update", "quest", qid, q["title"])
            fresh = owned("quests", qid)
            if fresh["status"] == "completed":
                game.set_quest_completed(fresh, True)  # re-applies XP cap/amount consistently
    return ok(_quest_out(owned("quests", qid), True))


@bp.route("/quests/<int:qid>/status", methods=["POST"])
@login_required
def quest_status(qid):
    data = payload()
    status = choice(data, "status", ("active", "completed", "abandoned"))
    with db.tx():
        q = owned("quests", qid)
        if q["is_system"]:
            raise ValidationError("مأموریت‌های سیستمی خودکار با فعالیت واقعی تکمیل می‌شوند.")
        if status == "completed":
            done, total = game.quest_items(q)
            if total and done < total:
                raise ValidationError("ابتدا همه مراحل این Quest را کامل کن.", code="incomplete")
            if not game.set_quest_completed(q, True):
                raise ValidationError("پیش‌نیاز این Quest هنوز کامل نشده است.", code="locked")
        elif status == "abandoned":
            if q["status"] == "completed":
                game.set_quest_completed(q, False)
            db.execute("UPDATE quests SET status='abandoned', updated_at=? WHERE id=?", (utc_str(), qid))
            game.log_activity("abandon", "quest", qid, q["title"])
        else:
            if q["status"] == "completed":
                game.set_quest_completed(q, False)
            else:
                db.execute("UPDATE quests SET status='active', updated_at=? WHERE id=?", (utc_str(), qid))
            game.log_activity("reopen", "quest", qid, q["title"])
        game.after_activity()
    return ok(_quest_out(owned("quests", qid), True))


@bp.route("/quests/<int:qid>", methods=["DELETE"])
@login_required
def delete_quest(qid):
    with db.tx():
        q = owned("quests", qid)
        if q["is_system"]:
            raise ValidationError("مأموریت‌های سیستمی حذف نمی‌شوند؛ در پایان دوره خودکار بایگانی می‌شوند.")
        db.execute("DELETE FROM quests WHERE id=?", (qid,))
        game.log_activity("delete", "quest", qid, q["title"])
        if q["parent_id"]:
            game.recompute_quest(q["parent_id"])
    return ok({"deleted": qid})


@bp.route("/quests/<int:qid>/steps", methods=["POST"])
@login_required
def add_step(qid):
    data = payload()
    with db.tx():
        q = owned("quests", qid)
        if q["is_system"]:
            raise ValidationError("مأموریت سیستمی مرحله ندارد.")
        sort = db.scalar("SELECT COALESCE(MAX(sort),0)+1 FROM quest_steps WHERE quest_id=?", (qid,))
        db.execute("INSERT INTO quest_steps(quest_id, title, sort) VALUES (?,?,?)", (qid, text(data, "title", 200, required=True), sort))
        game.recompute_quest(qid)
    return ok(_quest_out(owned("quests", qid), True), 201)


def _owned_step(sid):
    row = db.query("SELECT s.* FROM quest_steps s JOIN quests q ON q.id=s.quest_id WHERE s.id=? AND q.user_id=?",
                   (sid, _uid()), one=True)
    if not row:
        abort(404)
    return row


@bp.route("/steps/<int:sid>", methods=["PATCH"])
@login_required
def update_step(sid):
    data = payload()
    with db.tx():
        s = _owned_step(sid)
        q = owned("quests", s["quest_id"])
        if "title" in data:
            db.execute("UPDATE quest_steps SET title=? WHERE id=?", (text(data, "title", 200, required=True), sid))
        if "done" in data:
            done = 1 if boolean(data, "done") else 0
            if done and q.get("prereq_id"):
                pre = db.scalar("SELECT status FROM quests WHERE id=?", (q["prereq_id"],), default="completed")
                if pre != "completed":
                    raise ValidationError("این Quest قفل است؛ ابتدا پیش‌نیاز را کامل کن.", code="locked")
            db.execute("UPDATE quest_steps SET done=?, done_at=? WHERE id=?", (done, utc_str() if done else None, sid))
            game.recompute_quest(s["quest_id"])
            game.after_activity()
    return ok(_quest_out(owned("quests", s["quest_id"]), True))


@bp.route("/steps/<int:sid>", methods=["DELETE"])
@login_required
def delete_step(sid):
    with db.tx():
        s = _owned_step(sid)
        db.execute("DELETE FROM quest_steps WHERE id=?", (sid,))
        game.recompute_quest(s["quest_id"])
    return ok(_quest_out(owned("quests", s["quest_id"]), True))


@bp.route("/tasks/<int:tid>/to-quest", methods=["POST"])
@login_required
def task_to_quest(tid):
    """Promote a task into a personal quest; its subtasks become quest steps."""
    with db.tx():
        t = owned("tasks", tid)
        now = utc_str()
        diff = {"easy": "easy", "medium": "medium", "hard": "hard"}.get(t["difficulty"], "medium")
        qid = db.execute(
            "INSERT INTO quests(user_id, title, description, qtype, difficulty, start_date, deadline, xp_reward, goal_id, "
            "category_id, created_at, updated_at) VALUES (?,?,?, 'personal', ?,?,?,?,?,?,?,?)",
            (_uid(), t["title"], t["description"], diff, game.today_str(), (t["deadline"] or "")[:10] or None,
             min(game.QUEST_XP_MAX[diff], game.xp_config()["quest_special"]), t["goal_id"], t["category_id"], now, now))
        for s in db.query("SELECT title, done, sort FROM task_subtasks WHERE task_id=? ORDER BY sort", (tid,)):
            db.execute("INSERT INTO quest_steps(quest_id, title, done, sort) VALUES (?,?,?,?)", (qid, s["title"], s["done"], s["sort"]))
        db.execute("UPDATE tasks SET quest_id=?, updated_at=? WHERE id=?", (qid, now, tid))
        game.log_activity("to_quest", "task", tid, qid)
        game.recompute_quest(qid)
    return ok(_quest_out(owned("quests", qid), True), 201)


# ===========================================================================
# COMMAND CENTER — one request for all widgets
# ===========================================================================
@bp.route("/dashboard")
@login_required
def dashboard():
    uid = _uid()
    with db.tx():
        game.ensure_system_quests()
    today = game.today()
    ts = today.isoformat()
    base = ("SELECT t.*, c.name category_name, c.color category_color FROM tasks t LEFT JOIN categories c ON c.id=t.category_id "
            "WHERE t.user_id=? ")
    from .api_tasks import _decorate
    missions = _decorate(db.query(base + "AND t.status!='archived' AND (t.scheduled_date=? OR (t.scheduled_date IS NULL AND "
                                  "substr(t.deadline,1,10)=?) OR (t.completed_date=?)) ORDER BY t.completed_at IS NOT NULL, "
                                  "t.priority DESC, t.start_time", (uid, ts, ts, ts)))
    overdue_count = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_at IS NULL AND status!='archived' AND "
                              "((scheduled_date IS NOT NULL AND scheduled_date < ?) OR (deadline IS NOT NULL AND substr(deadline,1,10) < ?))",
                              (uid, ts, ts))
    habits = [_habit_out(h) for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active' ORDER BY sort, id", (uid,))]
    goals = [_goal_out(x) for x in db.query("SELECT * FROM goals WHERE user_id=? AND status='active' ORDER BY target_date IS NULL, "
                                            "target_date LIMIT 5", (uid,))]
    focus = db.query("SELECT COALESCE(SUM(actual_min),0) minutes, COUNT(*) sessions FROM focus_sessions WHERE user_id=? "
                     "AND status='completed' AND local_date=?", (uid, ts), one=True)
    week = []
    for i in range(6, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        week.append({
            "date": d,
            "tasks": db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_date=?", (uid, d)),
            "focus": db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' AND local_date=?", (uid, d)),
            "habits": db.scalar("SELECT COUNT(*) FROM habit_logs WHERE user_id=? AND log_date=?", (uid, d)),
            "xp": db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND local_date=?", (uid, d)),
        })
    quests = [_quest_out(q) for q in db.query("SELECT * FROM quests WHERE user_id=? AND status IN ('active','completed') AND "
                                               "((is_system=1 AND period_key=?) OR (is_system=0 AND status='active')) ORDER BY is_system DESC, "
                                               "deadline IS NULL, deadline LIMIT 6", (uid, "d:" + ts))]
    layouts = db.query("SELECT * FROM user_dashboard_layouts WHERE user_id=? ORDER BY id", (uid,))
    from .api_core import _clean_widgets
    for l in layouts:
        l["widgets"] = _clean_widgets(db.jloads(l["widgets"], []))
    world = game.world_state() if g.settings.get("world_enabled", 1) else None
    return ok({
        "today": ts, "character": game.character_summary(), "missions": missions, "overdue_count": overdue_count,
        "habits": habits, "goals": goals, "focus": dict(focus, goal=g.settings.get("daily_focus_goal_min", 120)),
        "week": week, "quests": quests, "layouts": layouts,
        "world": {"base_level": world["base_level"], "max_level": world["max_level"], "environment": world["environment"],
                  "next": next((m for m in world["modules"] if not m["unlocked"]), None)} if world else None,
        "motivational_message": g.settings.get("motivational_message"),
        "capacity": g.settings.get("daily_capacity_min", 480),
        "planned": sum(t["duration_min"] for t in missions if t["scheduled_date"] == ts),
    })
