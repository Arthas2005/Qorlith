"""Focus Room and Journal API."""
from datetime import timedelta

from flask import Blueprint, g, request

from .. import db
from ..jalali import now_utc, parse_date, parse_utc, utc_str
from ..security import login_required
from ..services import game
from ..util import (ValidationError, boolean, choice, date_field, integer, ok, owned, owned_id_or_none,
                    payload, text)

bp = Blueprint("api_focus", __name__, url_prefix="/api")

SOUNDS = ("off", "rain", "forest", "space", "white", "deep")
MOODS = ("great", "good", "neutral", "tired", "sad")
ETYPES = ("note", "event", "success", "problem", "idea")
MOOD_SCORE = {"great": 5, "good": 4, "neutral": 3, "tired": 2, "sad": 1}


def _uid():
    return g.user["id"]


# ===========================================================================
# FOCUS
# ===========================================================================
@bp.route("/focus")
@login_required
def focus_overview():
    uid = _uid()
    today = game.today()
    ts = today.isoformat()
    running = db.query("SELECT * FROM focus_sessions WHERE user_id=? AND status='running' ORDER BY id DESC LIMIT 1", (uid,), one=True)
    if running:
        running["elapsed_sec"] = int((now_utc() - parse_utc(running["started_at"])).total_seconds())
    page = max(1, request.args.get("page", 1, type=int))
    history = db.query("SELECT f.*, t.title task_title FROM focus_sessions f LEFT JOIN tasks t ON t.id=f.task_id WHERE f.user_id=? "
                       "AND f.status!='running' ORDER BY f.id DESC LIMIT 20 OFFSET ?", (uid, (page - 1) * 20))
    days = []
    for i in range(13, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        days.append({"date": d, "minutes": db.scalar(
            "SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' AND local_date=?", (uid, d))})
    stats = db.query("SELECT COUNT(*) sessions, COALESCE(SUM(actual_min),0) minutes, COALESCE(MAX(actual_min),0) longest, "
                     "COALESCE(AVG(actual_min),0) avg FROM focus_sessions WHERE user_id=? AND status='completed'", (uid,), one=True)
    today_row = db.query("SELECT COALESCE(SUM(actual_min),0) minutes, COUNT(*) sessions FROM focus_sessions WHERE user_id=? "
                         "AND status='completed' AND local_date=?", (uid, ts), one=True)
    tasks = db.query("SELECT id, title FROM tasks WHERE user_id=? AND completed_at IS NULL AND status IN ('todo','in_progress') "
                     "ORDER BY scheduled_date=? DESC, priority DESC LIMIT 30", (uid, ts))
    cfg = game.xp_config()
    return ok({
        "running": running, "history": history, "days": days, "stats": stats, "today": today_row,
        "goal": g.settings.get("daily_focus_goal_min", 120), "tasks": tasks,
        "focus_xp_today": game.xp_today("focus"), "focus_daily_cap": cfg["focus_daily_cap"],
        "xp_per_25": cfg["focus_per_25"], "min_minutes": game.MIN_FOCUS_XP_MIN,
        "timer": {k: g.settings.get(k) for k in ("pomodoro_min", "short_break_min", "long_break_min", "long_break_every")},
    })


@bp.route("/focus/start", methods=["POST"])
@login_required
def focus_start():
    data = payload()
    with db.tx():
        running = db.query("SELECT * FROM focus_sessions WHERE user_id=? AND status='running'", (_uid(),))
        for r in running:
            # Only one session at a time; stale ones are closed as abandoned (no XP).
            db.execute("UPDATE focus_sessions SET status='abandoned', ended_at=? WHERE id=?", (utc_str(), r["id"]))
        planned = integer(data, "planned_min", 1, 240, default=g.settings.get("pomodoro_min", 25))
        fid = db.execute(
            "INSERT INTO focus_sessions(user_id, mode, label, task_id, planned_min, sound, status, started_at, local_date) "
            "VALUES (?,?,?,?,?,?, 'running', ?, ?)",
            (_uid(), choice(data, "mode", ("pomodoro", "custom"), default="pomodoro"), text(data, "label", 120),
             owned_id_or_none("tasks", data.get("task_id")), planned, choice(data, "sound", SOUNDS, default="off"),
             utc_str(), game.today_str()))
    return ok(owned("focus_sessions", fid), 201)


@bp.route("/focus/<int:fid>/finish", methods=["POST"])
@login_required
def focus_finish(fid):
    """The browser reports focused minutes; the server caps them by real
    elapsed wall-clock time since start, so XP cannot be inflated."""
    data = payload()
    with db.tx():
        s = owned("focus_sessions", fid)
        if s["status"] != "running":
            return ok({"session": s, "xp": game.net_xp("focus:%d" % fid), "already": True})
        elapsed_sec = max(0, int((now_utc() - parse_utc(s["started_at"])).total_seconds()))
        paused = integer(data, "paused_sec", 0, 86400, default=0)
        claimed = integer(data, "actual_min", 0, 600, default=0)
        verified = max(0, (elapsed_sec - paused) // 60)
        # small grace for network latency (1 min)
        actual = max(0, min(claimed, verified + 1, s["planned_min"]))
        status = "completed" if actual >= 5 and not boolean(data, "abandon") else "abandoned"
        db.execute("UPDATE focus_sessions SET status=?, actual_min=?, paused_sec=?, ended_at=? WHERE id=?",
                   (status, actual if status == "completed" else actual, paused, utc_str(), fid))
        s = owned("focus_sessions", fid)
        xp = game.sync_focus(s) if status == "completed" else 0
        game.log_activity("focus_" + status, "focus", fid, actual)
        if s["task_id"] and status == "completed":
            db.execute("UPDATE tasks SET actual_min=COALESCE(actual_min,0)+?, updated_at=? WHERE id=? AND user_id=?",
                       (actual, utc_str(), s["task_id"], _uid()))
        today_min = db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' "
                              "AND local_date=?", (_uid(), game.today_str()))
    return ok({"session": s, "xp": xp, "verified_min": verified, "today_minutes": today_min,
               "goal": g.settings.get("daily_focus_goal_min", 120),
               "capped": status == "completed" and xp < game.focus_xp_for(actual)})


@bp.route("/focus/<int:fid>", methods=["DELETE"])
@login_required
def focus_delete(fid):
    with db.tx():
        owned("focus_sessions", fid)
        db.execute("DELETE FROM focus_sessions WHERE id=?", (fid,))
        game.log_activity("delete", "focus", fid)
    return ok({"deleted": fid})


# ===========================================================================
# JOURNAL
# ===========================================================================
def _entry_out(e, full=False):
    if e["is_private"] and not full:
        e["content"] = ""
        e["excerpt"] = ""
    else:
        e["excerpt"] = (e["content"] or "")[:220]
        if not full:
            e["content"] = None
    return e


@bp.route("/journal")
@login_required
def list_journal():
    a = request.args
    where, params = ["user_id=?"], [_uid()]
    if a.get("q"):
        like = "%" + a["q"][:80].replace("%", "") + "%"
        where.append("(title LIKE ? OR (is_private=0 AND content LIKE ?) OR category LIKE ?)")
        params += [like, like, like]
    if a.get("mood") in MOODS:
        where.append("mood=?")
        params.append(a["mood"])
    if a.get("etype") in ETYPES:
        where.append("etype=?")
        params.append(a["etype"])
    if a.get("category"):
        where.append("category=?")
        params.append(a["category"][:40])
    if a.get("date"):
        where.append("entry_date=?")
        params.append(a["date"][:10])
    if a.get("start") and a.get("end"):
        where.append("entry_date BETWEEN ? AND ?")
        params += [a["start"][:10], a["end"][:10]]
    page = max(1, a.get("page", 1, type=int))
    total = db.scalar("SELECT COUNT(*) FROM journal_entries WHERE " + " AND ".join(where), params)
    rows = db.query("SELECT * FROM journal_entries WHERE %s ORDER BY entry_date DESC, id DESC LIMIT 20 OFFSET ?"
                    % " AND ".join(where), params + [(page - 1) * 20])
    cats = [r["category"] for r in db.query("SELECT DISTINCT category FROM journal_entries WHERE user_id=? AND category!='' "
                                            "ORDER BY category", (_uid(),))]
    return ok({"items": [_entry_out(r) for r in rows], "total": total, "page": page, "categories": cats})


@bp.route("/journal/<int:jid>")
@login_required
def get_entry(jid):
    return ok(_entry_out(owned("journal_entries", jid), full=True))


def _entry_fields(data, partial):
    f = {}
    has = lambda k: (k in data) or not partial  # noqa: E731
    if has("entry_date"):
        f["entry_date"] = date_field(data, "entry_date") or game.today_str()
        if f["entry_date"] > game.today_str():
            raise ValidationError("تاریخ یادداشت نمی‌تواند در آینده باشد.", "entry_date")
    if has("title"):
        f["title"] = text(data, "title", 160)
    if has("content"):
        f["content"] = text(data, "content", 20000)
    if has("mood"):
        f["mood"] = choice(data, "mood", MOODS)
    if has("etype"):
        f["etype"] = choice(data, "etype", ETYPES, default="note")
    if has("category"):
        f["category"] = text(data, "category", 40)
    if has("is_private"):
        f["is_private"] = 1 if boolean(data, "is_private", bool(g.settings.get("journal_private_default"))) else 0
    if not partial and not (f.get("title") or f.get("content") or f.get("mood")):
        raise ValidationError("یادداشت خالی است. عنوان، متن یا حال‌وهوا را وارد کن.")
    return f


@bp.route("/journal", methods=["POST"])
@login_required
def create_entry():
    f = _entry_fields(payload(), partial=False)
    now = utc_str()
    with db.tx():
        cols = list(f) + ["user_id", "created_at", "updated_at"]
        jid = db.execute("INSERT INTO journal_entries(%s) VALUES (%s)" % (",".join(cols), ",".join("?" * len(cols))),
                         list(f.values()) + [_uid(), now, now])
        game.log_activity("create", "journal", jid, f.get("etype"))
        game.sync_journal_day(f["entry_date"])
    return ok(_entry_out(owned("journal_entries", jid), True), 201)


@bp.route("/journal/<int:jid>", methods=["PATCH"])
@login_required
def update_entry(jid):
    f = _entry_fields(payload(), partial=True)
    with db.tx():
        old = owned("journal_entries", jid)
        if f:
            f["updated_at"] = utc_str()
            db.execute("UPDATE journal_entries SET %s WHERE id=?" % ", ".join("%s=?" % k for k in f), list(f.values()) + [jid])
            game.log_activity("update", "journal", jid)
            if f.get("entry_date") and f["entry_date"] != old["entry_date"]:
                game.sync_journal_day(old["entry_date"])
                game.sync_journal_day(f["entry_date"])
    return ok(_entry_out(owned("journal_entries", jid), True))


@bp.route("/journal/<int:jid>", methods=["DELETE"])
@login_required
def delete_entry(jid):
    with db.tx():
        e = owned("journal_entries", jid)
        db.execute("DELETE FROM journal_entries WHERE id=?", (jid,))
        game.log_activity("delete", "journal", jid)
    return ok({"deleted": jid})


@bp.route("/journal/moods")
@login_required
def moods():
    days = min(365, max(7, request.args.get("days", 60, type=int)))
    since = (game.today() - timedelta(days=days - 1)).isoformat()
    rows = db.query("SELECT entry_date d, mood FROM journal_entries WHERE user_id=? AND mood IS NOT NULL AND entry_date >= ? "
                    "ORDER BY entry_date", (_uid(), since))
    by_day = {}
    for r in rows:
        by_day.setdefault(r["d"], []).append(MOOD_SCORE[r["mood"]])
    trend = [{"date": d, "score": round(sum(v) / len(v), 2)} for d, v in sorted(by_day.items())]
    counts = {m: sum(1 for r in rows if r["mood"] == m) for m in MOODS}
    return ok({"trend": trend, "counts": counts, "days": days})


@bp.route("/journal/days")
@login_required
def journal_days():
    start = request.args.get("start", "")[:10]
    end = request.args.get("end", "")[:10]
    if not (parse_date(start) and parse_date(end)):
        raise ValidationError("بازه تاریخ نامعتبر است.")
    rows = db.query("SELECT entry_date d, COUNT(*) n, MAX(mood) mood FROM journal_entries WHERE user_id=? AND entry_date BETWEEN ? AND ? "
                    "GROUP BY entry_date", (_uid(), start, end))
    return ok({r["d"]: {"n": r["n"], "mood": r["mood"]} for r in rows})
