"""Tasks, daily planner and calendar API."""
from datetime import date, timedelta

from flask import Blueprint, g, request

from .. import db
from ..jalali import (jalali_month_length, local_to_utc, parse_date, parse_utc, to_gregorian, to_jalali,
                      utc_str, utc_to_local, now_utc)
from ..security import login_required
from ..services import game
from ..util import (ValidationError, boolean, choice, date_field, datetime_field, integer, ok, owned,
                    owned_id_or_none, payload, text, time_field)

bp = Blueprint("api_tasks", __name__, url_prefix="/api")

STATUSES = ("backlog", "todo", "in_progress", "completed", "archived")
DIFFICULTIES = ("easy", "medium", "hard")
RECURRENCES = ("none", "daily", "workdays", "weekly", "monthly")
SORTS = {
    "priority": "t.priority DESC, t.deadline IS NULL, t.deadline",
    "deadline": "t.deadline IS NULL, t.deadline, t.priority DESC",
    "created": "t.created_at DESC",
    "updated": "t.updated_at DESC",
    "scheduled": "t.scheduled_date IS NULL, t.scheduled_date, t.start_time IS NULL, t.start_time",
    "title": "t.title COLLATE NOCASE",
    "manual": "t.sort_order, t.id",
}


def _uid():
    return g.user["id"]


# ---------------------------------------------------------------------------
# Serialization
# ---------------------------------------------------------------------------
def _decorate(rows, full=False):
    if not rows:
        return rows
    ids = [r["id"] for r in rows]
    marks = ",".join("?" * len(ids))
    subs = db.query("SELECT * FROM task_subtasks WHERE task_id IN (%s) ORDER BY sort, id" % marks, ids)
    tags = db.query("SELECT tt.task_id, t.name FROM task_tags tt JOIN tags t ON t.id=tt.tag_id WHERE tt.task_id IN (%s)" % marks, ids)
    deps = db.query("SELECT d.task_id, d.depends_on_id, t.title, t.completed_at FROM task_dependencies d "
                    "JOIN tasks t ON t.id=d.depends_on_id WHERE d.task_id IN (%s)" % marks, ids)
    rems = db.query("SELECT entity_id, remind_at FROM reminders WHERE entity_type='task' AND sent=0 AND user_id=? "
                    "AND entity_id IN (%s)" % marks, [_uid()] + ids)
    tz = game.tz_name()
    today = game.today_str()
    for r in rows:
        r["subtasks"] = [s for s in subs if s["task_id"] == r["id"]] if full else None
        mine = [s for s in subs if s["task_id"] == r["id"]]
        r["subtasks_total"] = len(mine)
        r["subtasks_done"] = sum(1 for s in mine if s["done"])
        r["tags"] = [t["name"] for t in tags if t["task_id"] == r["id"]]
        r["dependencies"] = [{"id": d["depends_on_id"], "title": d["title"], "done": bool(d["completed_at"])}
                             for d in deps if d["task_id"] == r["id"]]
        r["blocked"] = any(not d["done"] for d in r["dependencies"])
        rem = next((x for x in rems if x["entity_id"] == r["id"]), None)
        local = utc_to_local(rem["remind_at"], tz) if rem else None
        r["reminder"] = local.strftime("%Y-%m-%d %H:%M") if local else None
        r["overdue"] = bool(not r["completed_at"] and r["status"] != "archived" and (
            (r["deadline"] and r["deadline"][:10] < today) or (r["scheduled_date"] and r["scheduled_date"] < today)))
        if r.get("timer_started_at"):
            started = parse_utc(r["timer_started_at"])
            r["timer_elapsed_sec"] = int((now_utc() - started).total_seconds()) if started else 0
        if not full:
            r.pop("subtasks")
    return rows


def _task(tid):
    owned("tasks", tid)
    return _decorate(db.query("SELECT * FROM tasks WHERE id=?", (tid,)), full=True)[0]


# ---------------------------------------------------------------------------
# Listing & search
# ---------------------------------------------------------------------------
@bp.route("/tasks")
@login_required
def list_tasks():
    a = request.args
    where, params = ["t.user_id=?"], [_uid()]
    statuses = [s for s in (a.get("status") or "").split(",") if s in STATUSES]
    if statuses:
        where.append("t.status IN (%s)" % ",".join("?" * len(statuses)))
        params += statuses
    elif a.get("include_archived") != "1":
        where.append("t.status != 'archived'")
    if a.get("q"):
        like = "%" + a["q"][:80].replace("%", "") + "%"
        where.append("(t.title LIKE ? OR t.description LIKE ? OR t.notes LIKE ?)")
        params += [like, like, like]
    for key in ("category_id", "goal_id", "quest_id", "priority"):
        if a.get(key, type=int) is not None:
            where.append("t.%s=?" % key)
            params.append(a.get(key, type=int))
    if a.get("difficulty") in DIFFICULTIES:
        where.append("t.difficulty=?")
        params.append(a["difficulty"])
    if a.get("tag"):
        where.append("t.id IN (SELECT tt.task_id FROM task_tags tt JOIN tags tg ON tg.id=tt.tag_id WHERE tg.user_id=? AND tg.name=?)")
        params += [_uid(), a["tag"][:40]]
    if a.get("date"):
        where.append("t.scheduled_date=?")
        params.append(a["date"][:10])
    if a.get("unscheduled") == "1":
        where.append("t.scheduled_date IS NULL")
    if a.get("overdue") == "1":
        today = game.today_str()
        where.append("t.completed_at IS NULL AND ((t.deadline IS NOT NULL AND substr(t.deadline,1,10) < ?) OR "
                     "(t.scheduled_date IS NOT NULL AND t.scheduled_date < ?))")
        params += [today, today]
    order = SORTS.get(a.get("sort"), SORTS["manual"] if a.get("view") == "kanban" else SORTS["priority"])
    per_page = min(200, max(1, a.get("per_page", 50, type=int)))
    page = max(1, a.get("page", 1, type=int))
    total = db.scalar("SELECT COUNT(*) FROM tasks t WHERE " + " AND ".join(where), params)
    rows = db.query("SELECT t.*, c.name category_name, c.color category_color FROM tasks t "
                    "LEFT JOIN categories c ON c.id=t.category_id WHERE %s ORDER BY %s LIMIT ? OFFSET ?"
                    % (" AND ".join(where), order), params + [per_page, (page - 1) * per_page])
    return ok({"items": _decorate(rows), "total": total, "page": page, "per_page": per_page})


@bp.route("/tasks/<int:tid>")
@login_required
def get_task(tid):
    task = _task(tid)
    task["history"] = db.query("SELECT action, detail, created_at FROM activity_logs WHERE user_id=? AND entity_type='task' "
                               "AND entity_id=? ORDER BY id DESC LIMIT 20", (_uid(), tid))
    task["xp_earned"] = game.net_xp("task:%d" % tid)
    return ok(task)


# ---------------------------------------------------------------------------
# Create / update
# ---------------------------------------------------------------------------
def _fields(data, partial):
    f = {}

    def has(k):
        return (k in data) or not partial

    if has("title"):
        f["title"] = text(data, "title", 200, required=True)
    if has("description"):
        f["description"] = text(data, "description", 4000)
    if has("notes"):
        f["notes"] = text(data, "notes", 4000)
    if has("priority"):
        f["priority"] = integer(data, "priority", 1, 4, default=2)
    if has("difficulty"):
        f["difficulty"] = choice(data, "difficulty", DIFFICULTIES, default="medium")
    if has("category_id"):
        f["category_id"] = owned_id_or_none("categories", data.get("category_id"))
    if has("goal_id"):
        f["goal_id"] = owned_id_or_none("goals", data.get("goal_id"))
    if has("quest_id"):
        f["quest_id"] = owned_id_or_none("quests", data.get("quest_id"))
    if has("scheduled_date"):
        f["scheduled_date"] = date_field(data, "scheduled_date")
    if has("start_time"):
        f["start_time"] = time_field(data, "start_time")
    if has("end_time"):
        f["end_time"] = time_field(data, "end_time")
    if has("duration_min"):
        f["duration_min"] = integer(data, "duration_min", 5, 1440, default=30)
    if has("deadline"):
        f["deadline"] = datetime_field(data, "deadline")
    if has("recurrence"):
        f["recurrence"] = choice(data, "recurrence", RECURRENCES, default="none")
    if "status" in data:
        f["status"] = choice(data, "status", STATUSES)
    if "actual_min" in data:
        f["actual_min"] = integer(data, "actual_min", 0, 100000)
    # derive duration/end from start/end
    st, et = f.get("start_time"), f.get("end_time")
    if st and et:
        sm, em = _mins(st), _mins(et)
        if em <= sm:
            raise ValidationError("ساعت پایان باید بعد از ساعت شروع باشد.", "end_time")
        f["duration_min"] = em - sm
    elif st and f.get("duration_min") and "end_time" not in data:
        f["end_time"] = _fmt_min(min(_mins(st) + f["duration_min"], 1439))
    return f


def _mins(hm):
    h, m = hm.split(":")
    return int(h) * 60 + int(m)


def _fmt_min(m):
    return "%02d:%02d" % (m // 60, m % 60)


def _check_capacity(day, extra_min, exclude_id=None, force=False):
    if not day or force:
        return
    capacity = int(g.settings.get("daily_capacity_min") or 480)
    planned = db.scalar("SELECT COALESCE(SUM(duration_min),0) FROM tasks WHERE user_id=? AND scheduled_date=? "
                        "AND status!='archived' AND id != ?", (_uid(), day, exclude_id or 0))
    if planned + extra_min > capacity:
        raise ValidationError(
            "ظرفیت این روز پر می‌شود: %d دقیقه برنامه از %d دقیقه ظرفیت." % (planned + extra_min, capacity),
            code="over_capacity", extra={"planned": planned, "capacity": capacity, "adding": extra_min})


def _save_tags(tid, names):
    if names is None:
        return
    if isinstance(names, str):
        names = [n for n in names.split(",")]
    clean = []
    for n in names[:15]:
        n = str(n).strip().lstrip("#")[:40]
        if n and n not in clean:
            clean.append(n)
    db.execute("DELETE FROM task_tags WHERE task_id=?", (tid,))
    for n in clean:
        db.execute("INSERT OR IGNORE INTO tags(user_id, name) VALUES (?,?)", (_uid(), n))
        tag_id = db.scalar("SELECT id FROM tags WHERE user_id=? AND name=?", (_uid(), n))
        db.execute("INSERT OR IGNORE INTO task_tags(task_id, tag_id) VALUES (?,?)", (tid, tag_id))


def _save_dependencies(tid, ids):
    if ids is None:
        return
    clean = []
    for x in ids[:20]:
        try:
            x = int(x)
        except (TypeError, ValueError):
            continue
        if x == tid:
            raise ValidationError("یک کار نمی‌تواند به خودش وابسته باشد.")
        owned("tasks", x)
        clean.append(x)
    # cycle check: would any dependency (transitively) depend on tid?
    stack, seen = list(clean), set()
    while stack:
        cur = stack.pop()
        if cur == tid:
            raise ValidationError("این وابستگی یک چرخه ایجاد می‌کند.")
        if cur in seen:
            continue
        seen.add(cur)
        stack += [r["depends_on_id"] for r in db.query("SELECT depends_on_id FROM task_dependencies WHERE task_id=?", (cur,))]
    db.execute("DELETE FROM task_dependencies WHERE task_id=?", (tid,))
    for x in clean:
        db.execute("INSERT OR IGNORE INTO task_dependencies(task_id, depends_on_id) VALUES (?,?)", (tid, x))


def _save_reminder(tid, data):
    if "reminder" not in data:
        return
    db.execute("DELETE FROM reminders WHERE user_id=? AND entity_type='task' AND entity_id=? AND sent=0", (_uid(), tid))
    value = datetime_field(data, "reminder")
    if not value:
        return
    if len(value) == 10:
        value += " 09:00"
    remind_at = local_to_utc(value[:10], value[11:16], game.tz_name())
    db.execute("INSERT INTO reminders(user_id, entity_type, entity_id, remind_at, created_at) VALUES (?,?,?,?,?)",
               (_uid(), "task", tid, remind_at, utc_str()))


def _save_subtasks(tid, items):
    if items is None:
        return
    db.execute("DELETE FROM task_subtasks WHERE task_id=?", (tid,))
    for i, s in enumerate(items[:50]):
        title = str((s.get("title") if isinstance(s, dict) else s) or "").strip()[:200]
        if title:
            done = 1 if isinstance(s, dict) and s.get("done") else 0
            db.execute("INSERT INTO task_subtasks(task_id, title, done, sort) VALUES (?,?,?,?)", (tid, title, done, i))


@bp.route("/tasks", methods=["POST"])
@login_required
def create_task():
    data = payload()
    f = _fields(data, partial=False)
    f.setdefault("status", "todo")
    if f["status"] in ("completed", "archived"):
        f["status"] = "todo"
    force = boolean(data, "force")
    now = utc_str()
    with db.tx():
        _check_capacity(f.get("scheduled_date"), f.get("duration_min", 30), force=force)
        f["sort_order"] = int(db.scalar("SELECT COALESCE(MAX(sort_order),0)+1 FROM tasks WHERE user_id=?", (_uid(),)))
        cols = list(f.keys()) + ["user_id", "created_at", "updated_at"]
        vals = list(f.values()) + [_uid(), now, now]
        tid = db.execute("INSERT INTO tasks(%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))), vals)
        _save_tags(tid, data.get("tags"))
        _save_dependencies(tid, data.get("dependencies"))
        _save_subtasks(tid, data.get("subtasks"))
        _save_reminder(tid, data)
        game.log_activity("create", "task", tid, f["title"])
        if f.get("quest_id"):
            game.recompute_quest(f["quest_id"])
    return ok(_task(tid), 201)


@bp.route("/tasks/<int:tid>", methods=["PATCH"])
@login_required
def update_task(tid):
    data = payload()
    with db.tx():
        task = owned("tasks", tid)
        f = _fields(data, partial=True)
        new_status = f.pop("status", None)
        day = f.get("scheduled_date", task["scheduled_date"])
        moving = ("scheduled_date" in f and f["scheduled_date"] != task["scheduled_date"]) or \
                 ("duration_min" in f and f["duration_min"] > task["duration_min"])
        if moving and task["status"] != "archived":
            _check_capacity(day, f.get("duration_min", task["duration_min"]), exclude_id=tid, force=boolean(data, "force"))
        old_quest = task["quest_id"]
        if f:
            f["updated_at"] = utc_str()
            db.execute("UPDATE tasks SET %s WHERE id=?" % ", ".join("%s=?" % k for k in f), list(f.values()) + [tid])
            if "scheduled_date" in f and f["scheduled_date"] != task["scheduled_date"]:
                game.log_activity("reschedule", "task", tid, "%s → %s" % (task["scheduled_date"] or "-", f["scheduled_date"] or "-"))
            else:
                game.log_activity("update", "task", tid, task["title"])
        _save_tags(tid, data.get("tags"))
        _save_dependencies(tid, data.get("dependencies"))
        _save_subtasks(tid, data.get("subtasks"))
        _save_reminder(tid, data)
        if new_status and new_status != task["status"]:
            _set_status(tid, new_status)
        else:
            fresh = db.query("SELECT * FROM tasks WHERE id=?", (tid,), one=True)
            if fresh["completed_at"]:
                game.sync_task(fresh)  # category/difficulty change keeps rewards consistent
        if old_quest and old_quest != f.get("quest_id", old_quest):
            game.recompute_quest(old_quest)
        new_q = db.scalar("SELECT quest_id FROM tasks WHERE id=?", (tid,), default=None)
        if new_q:
            game.recompute_quest(new_q)
    return ok(_task(tid))


def _set_status(tid, new_status):
    task = db.query("SELECT * FROM tasks WHERE id=?", (tid,), one=True)
    old = task["status"]
    now = utc_str()
    if new_status == "completed":
        pending = db.scalar("SELECT COUNT(*) FROM task_dependencies d JOIN tasks t ON t.id=d.depends_on_id "
                            "WHERE d.task_id=? AND t.completed_at IS NULL", (tid,))
        if pending:
            raise ValidationError("این کار به کارهای دیگری وابسته است که هنوز انجام نشده‌اند.", code="blocked")
        actual = task["actual_min"]
        if task["timer_started_at"]:
            started = parse_utc(task["timer_started_at"])
            actual = (actual or 0) + max(0, int((now_utc() - started).total_seconds() // 60))
        db.execute("UPDATE tasks SET status='completed', completed_at=?, completed_date=?, timer_started_at=NULL, "
                   "actual_min=?, updated_at=? WHERE id=?", (now, game.today_str(), actual, now, tid))
        game.log_activity("complete", "task", tid, task["title"])
        if not task["completed_at"]:
            game.mark_task_time_flags(task)
        _spawn_recurrence(task)
    elif new_status == "archived":
        db.execute("UPDATE tasks SET status='archived', prev_status=?, timer_started_at=NULL, updated_at=? WHERE id=?",
                   (old, now, tid))
        game.log_activity("archive", "task", tid, task["title"])
    else:
        db.execute("UPDATE tasks SET status=?, completed_at=NULL, completed_date=NULL, updated_at=? WHERE id=?",
                   (new_status, now, tid))
        game.log_activity("status", "task", tid, "%s → %s" % (old, new_status))
    game.sync_task(db.query("SELECT * FROM tasks WHERE id=?", (tid,), one=True))


def _next_date(d, rule):
    if rule == "daily":
        return d + timedelta(days=1)
    if rule == "workdays":  # Persian work week: Saturday..Wednesday
        n = d + timedelta(days=1)
        while n.weekday() in (3, 4):
            n += timedelta(days=1)
        return n
    if rule == "weekly":
        return d + timedelta(days=7)
    if rule == "monthly":  # same Jalali day next Jalali month
        jy, jm, jd = to_jalali(d.year, d.month, d.day)
        jm += 1
        if jm > 12:
            jm, jy = 1, jy + 1
        jd = min(jd, jalali_month_length(jy, jm))
        return date(*to_gregorian(jy, jm, jd))
    return None


def _spawn_recurrence(task):
    if task["recurrence"] == "none":
        return
    if db.scalar("SELECT 1 FROM tasks WHERE recurrence_parent_id=? AND user_id=?", (task["id"], _uid()), default=None):
        return  # already spawned (re-completion never duplicates)
    base = parse_date(task["scheduled_date"]) or game.today()
    nxt = _next_date(base, task["recurrence"])
    if not nxt:
        return
    delta = nxt - base
    deadline = task["deadline"]
    if deadline:
        dd = parse_date(deadline[:10]) + delta
        deadline = dd.isoformat() + deadline[10:]
    now = utc_str()
    new_id = db.execute(
        "INSERT INTO tasks(user_id, title, description, notes, status, priority, difficulty, category_id, goal_id, quest_id, "
        "scheduled_date, start_time, end_time, duration_min, deadline, recurrence, recurrence_parent_id, sort_order, created_at, updated_at) "
        "VALUES (?,?,?,?, 'todo', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (_uid(), task["title"], task["description"], "", task["priority"], task["difficulty"], task["category_id"],
         task["goal_id"], task["quest_id"], nxt.isoformat(), task["start_time"], task["end_time"], task["duration_min"],
         deadline, task["recurrence"], task["id"], task["sort_order"], now, now))
    for s in db.query("SELECT title, sort FROM task_subtasks WHERE task_id=?", (task["id"],)):
        db.execute("INSERT INTO task_subtasks(task_id, title, done, sort) VALUES (?,?,0,?)", (new_id, s["title"], s["sort"]))
    for t in db.query("SELECT tag_id FROM task_tags WHERE task_id=?", (task["id"],)):
        db.execute("INSERT INTO task_tags(task_id, tag_id) VALUES (?,?)", (new_id, t["tag_id"]))
    game.log_activity("recur", "task", new_id, task["title"])


@bp.route("/tasks/<int:tid>/status", methods=["POST"])
@login_required
def set_status(tid):
    data = payload()
    status = choice(data, "status", STATUSES)
    with db.tx():
        task = owned("tasks", tid)
        if status != task["status"]:
            _set_status(tid, status)
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>/complete", methods=["POST"])
@login_required
def complete(tid):
    with db.tx():
        task = owned("tasks", tid)
        if task["status"] != "completed":
            _set_status(tid, "completed")
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>/uncomplete", methods=["POST"])
@login_required
def uncomplete(tid):
    with db.tx():
        task = owned("tasks", tid)
        if task["status"] == "completed":
            _set_status(tid, "todo")
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>/restore", methods=["POST"])
@login_required
def restore(tid):
    with db.tx():
        task = owned("tasks", tid)
        if task["status"] == "archived":
            target = task["prev_status"] if task["prev_status"] in ("backlog", "todo", "in_progress", "completed") else "todo"
            now = utc_str()
            if target == "completed" and task["completed_at"]:
                db.execute("UPDATE tasks SET status='completed', updated_at=? WHERE id=?", (now, tid))
            else:
                db.execute("UPDATE tasks SET status=?, completed_at=NULL, completed_date=NULL, updated_at=? WHERE id=?",
                           (target if target != "completed" else "todo", now, tid))
            game.log_activity("restore", "task", tid, task["title"])
            game.sync_task(db.query("SELECT * FROM tasks WHERE id=?", (tid,), one=True))
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>/postpone", methods=["POST"])
@login_required
def postpone(tid):
    data = payload()
    with db.tx():
        task = owned("tasks", tid)
        target = date_field(data, "date")
        if not target:
            days = integer(data, "days", 1, 365, default=1)
            base = max(parse_date(task["scheduled_date"]) or game.today(), game.today())
            target = (base + timedelta(days=days)).isoformat()
        _check_capacity(target, task["duration_min"], exclude_id=tid, force=boolean(data, "force"))
        db.execute("UPDATE tasks SET scheduled_date=?, updated_at=? WHERE id=?", (target, utc_str(), tid))
        game.log_activity("postpone", "task", tid, target)
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>/timer", methods=["POST"])
@login_required
def timer(tid):
    """Optional real-time tracking of how long a task actually took."""
    action = choice(payload(), "action", ("start", "stop", "reset"))
    with db.tx():
        task = owned("tasks", tid)
        now = utc_str()
        if action == "start" and not task["timer_started_at"]:
            status = "in_progress" if task["status"] in ("todo", "backlog") else task["status"]
            db.execute("UPDATE tasks SET timer_started_at=?, status=?, updated_at=? WHERE id=?", (now, status, now, tid))
        elif action == "stop" and task["timer_started_at"]:
            mins = max(0, int((now_utc() - parse_utc(task["timer_started_at"])).total_seconds() // 60))
            db.execute("UPDATE tasks SET timer_started_at=NULL, actual_min=COALESCE(actual_min,0)+?, updated_at=? WHERE id=?",
                       (mins, now, tid))
        elif action == "reset":
            db.execute("UPDATE tasks SET timer_started_at=NULL, actual_min=NULL, updated_at=? WHERE id=?", (now, tid))
    return ok(_task(tid))


@bp.route("/tasks/<int:tid>", methods=["DELETE"])
@login_required
def delete_task(tid):
    with db.tx():
        task = owned("tasks", tid)
        db.execute("DELETE FROM reminders WHERE user_id=? AND entity_type='task' AND entity_id=?", (_uid(), tid))
        db.execute("DELETE FROM tasks WHERE id=?", (tid,))
        # XP ledger rows stay untouched: deleting never re-grants nor erases history.
        game.log_activity("delete", "task", tid, task["title"])
        if task["quest_id"]:
            game.recompute_quest(task["quest_id"])
    return ok({"deleted": tid})


@bp.route("/tasks/reorder", methods=["POST"])
@login_required
def reorder():
    data = payload()
    ids = data.get("ids") or []
    if not isinstance(ids, list) or len(ids) > 500:
        raise ValidationError("ترتیب نامعتبر است.")
    with db.tx():
        for i, tid in enumerate(ids):
            db.execute("UPDATE tasks SET sort_order=? WHERE id=? AND user_id=?", (i, int(tid), _uid()))
    return ok({"count": len(ids)})


@bp.route("/tasks/bulk", methods=["POST"])
@login_required
def bulk():
    """Bulk actions require explicit confirmation flag from the UI."""
    data = payload()
    if not boolean(data, "confirmed"):
        raise ValidationError("برای عملیات گروهی تأیید لازم است.")
    action = choice(data, "action", ("complete", "archive", "delete", "schedule"))
    ids = [int(x) for x in (data.get("ids") or [])][:200]
    with db.tx():
        for tid in ids:
            task = owned("tasks", tid)
            if action == "complete" and task["status"] != "completed":
                try:
                    _set_status(tid, "completed")
                except ValidationError:
                    continue
            elif action == "archive" and task["status"] != "archived":
                _set_status(tid, "archived")
            elif action == "delete":
                db.execute("DELETE FROM tasks WHERE id=?", (tid,))
                game.log_activity("delete", "task", tid, task["title"])
            elif action == "schedule":
                db.execute("UPDATE tasks SET scheduled_date=?, updated_at=? WHERE id=?",
                           (date_field(data, "date") or game.today_str(), utc_str(), tid))
    return ok({"count": len(ids)})


# ---------------------------------------------------------------------------
# Subtasks
# ---------------------------------------------------------------------------
@bp.route("/tasks/<int:tid>/subtasks", methods=["POST"])
@login_required
def add_subtask(tid):
    data = payload()
    with db.tx():
        owned("tasks", tid)
        sort = db.scalar("SELECT COALESCE(MAX(sort),0)+1 FROM task_subtasks WHERE task_id=?", (tid,))
        db.execute("INSERT INTO task_subtasks(task_id, title, sort) VALUES (?,?,?)", (tid, text(data, "title", 200, required=True), sort))
    return ok(_task(tid), 201)


def _owned_subtask(sid):
    row = db.query("SELECT s.* FROM task_subtasks s JOIN tasks t ON t.id=s.task_id WHERE s.id=? AND t.user_id=?",
                   (sid, _uid()), one=True)
    if not row:
        from flask import abort
        abort(404)
    return row


@bp.route("/subtasks/<int:sid>", methods=["PATCH"])
@login_required
def update_subtask(sid):
    data = payload()
    with db.tx():
        s = _owned_subtask(sid)
        if "done" in data:
            db.execute("UPDATE task_subtasks SET done=? WHERE id=?", (1 if boolean(data, "done") else 0, sid))
        if "title" in data:
            db.execute("UPDATE task_subtasks SET title=? WHERE id=?", (text(data, "title", 200, required=True), sid))
    return ok(_task(s["task_id"]))


@bp.route("/subtasks/<int:sid>", methods=["DELETE"])
@login_required
def delete_subtask(sid):
    with db.tx():
        s = _owned_subtask(sid)
        db.execute("DELETE FROM task_subtasks WHERE id=?", (sid,))
    return ok(_task(s["task_id"]))


# ---------------------------------------------------------------------------
# Daily planner
# ---------------------------------------------------------------------------
@bp.route("/planner")
@login_required
def planner():
    day = parse_date(request.args.get("date")) or game.today()
    ds = day.isoformat()
    uid = _uid()
    base = ("SELECT t.*, c.name category_name, c.color category_color FROM tasks t LEFT JOIN categories c "
            "ON c.id=t.category_id WHERE t.user_id=? ")
    tasks = _decorate(db.query(base + "AND t.scheduled_date=? AND t.status!='archived' "
                               "ORDER BY t.start_time IS NULL, t.start_time, t.sort_order", (uid, ds)))
    today = game.today_str()
    overdue = _decorate(db.query(base + "AND t.completed_at IS NULL AND t.status!='archived' AND ("
                                 "(t.scheduled_date IS NOT NULL AND t.scheduled_date < ?) OR "
                                 "(t.deadline IS NOT NULL AND substr(t.deadline,1,10) < ?)) ORDER BY t.priority DESC LIMIT 30",
                                 (uid, today, today)))
    unscheduled = _decorate(db.query(base + "AND t.scheduled_date IS NULL AND t.status IN ('backlog','todo','in_progress') "
                                     "ORDER BY t.priority DESC, t.deadline IS NULL, t.deadline LIMIT 40", (uid,)))
    capacity = int(g.settings.get("daily_capacity_min") or 480)
    planned = sum(t["duration_min"] for t in tasks)
    done_min = sum(t["duration_min"] for t in tasks if t["completed_at"])
    timed = sorted([t for t in tasks if t["start_time"]], key=lambda t: t["start_time"])
    conflicts = []
    for i in range(1, len(timed)):
        prev_end = timed[i - 1]["end_time"] or _fmt_min(min(_mins(timed[i - 1]["start_time"]) + timed[i - 1]["duration_min"], 1439))
        if timed[i]["start_time"] < prev_end:
            conflicts.append([timed[i - 1]["id"], timed[i]["id"]])
    habits = [h for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active' ORDER BY sort, id", (uid,))
              if game.habit_scheduled(h, day)]
    logs = {r["habit_id"]: r for r in db.query("SELECT * FROM habit_logs WHERE user_id=? AND log_date=?", (uid, ds))}
    for h in habits:
        h["log"] = logs.get(h["id"])
    focus = db.query("SELECT COALESCE(SUM(actual_min),0) minutes, COUNT(*) sessions FROM focus_sessions WHERE user_id=? "
                     "AND status='completed' AND local_date=?", (uid, ds), one=True)
    return ok({
        "date": ds, "is_today": ds == today, "tasks": tasks, "overdue": overdue, "unscheduled": unscheduled,
        "capacity": capacity, "planned": planned, "free": max(0, capacity - planned), "done_min": done_min,
        "conflicts": conflicts, "habits": habits, "focus": focus,
    })


# ---------------------------------------------------------------------------
# Calendar
# ---------------------------------------------------------------------------
@bp.route("/calendar")
@login_required
def calendar():
    start = parse_date(request.args.get("start")) or game.today()
    end = parse_date(request.args.get("end")) or start + timedelta(days=41)
    if (end - start).days > 120:
        end = start + timedelta(days=120)
    s, e = start.isoformat(), end.isoformat()
    uid = _uid()
    params = [uid, s, e, s, e]
    where = ("t.user_id=? AND t.status!='archived' AND ((t.scheduled_date BETWEEN ? AND ?) OR "
             "(t.deadline IS NOT NULL AND substr(t.deadline,1,10) BETWEEN ? AND ?))")
    cat = request.args.get("category_id", type=int)
    if cat:
        where += " AND t.category_id=?"
        params.append(cat)
    tasks = db.query("SELECT t.id, t.title, t.status, t.priority, t.scheduled_date, t.start_time, t.end_time, t.duration_min, "
                     "t.deadline, t.completed_at, t.category_id, c.color category_color, c.name category_name FROM tasks t "
                     "LEFT JOIN categories c ON c.id=t.category_id WHERE %s ORDER BY t.start_time IS NULL, t.start_time" % where, params)
    today = game.today_str()
    for t in tasks:
        t["overdue"] = bool(not t["completed_at"] and ((t["scheduled_date"] and t["scheduled_date"] < today) or
                                                       (t["deadline"] and t["deadline"][:10] < today)))
    goals = db.query("SELECT id, title, target_date, status, color FROM goals WHERE user_id=? AND target_date BETWEEN ? AND ?"
                     + (" AND category_id=?" if cat else ""), [uid, s, e] + ([cat] if cat else []))
    quests = db.query("SELECT id, title, deadline, status, qtype FROM quests WHERE user_id=? AND is_system=0 AND deadline BETWEEN ? AND ?"
                      + (" AND category_id=?" if cat else ""), [uid, s, e] + ([cat] if cat else []))
    habit_days = db.query("SELECT l.log_date d, COUNT(*) n FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.user_id=? "
                          "AND l.value >= h.target_value AND l.log_date BETWEEN ? AND ? GROUP BY l.log_date", (uid, s, e))
    journal_days = db.query("SELECT entry_date d, MAX(mood) mood, COUNT(*) n FROM journal_entries WHERE user_id=? "
                            "AND entry_date BETWEEN ? AND ? GROUP BY entry_date", (uid, s, e))
    focus_days = db.query("SELECT local_date d, SUM(actual_min) m FROM focus_sessions WHERE user_id=? AND status='completed' "
                          "AND local_date BETWEEN ? AND ? GROUP BY local_date", (uid, s, e))
    days = {}
    for t in tasks:
        d = t["scheduled_date"] or (t["deadline"] or "")[:10]
        info = days.setdefault(d, {"total": 0, "done": 0, "overdue": 0})
        info["total"] += 1
        info["done"] += 1 if t["completed_at"] else 0
        info["overdue"] += 1 if t["overdue"] else 0
    for d, info in days.items():
        info["complete"] = info["total"] > 0 and info["done"] == info["total"]
    return ok({"start": s, "end": e, "tasks": tasks, "goals": goals, "quests": quests, "days": days,
               "habit_days": {r["d"]: r["n"] for r in habit_days},
               "journal_days": {r["d"]: r for r in journal_days},
               "focus_days": {r["d"]: r["m"] for r in focus_days}})
