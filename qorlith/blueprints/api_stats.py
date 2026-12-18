"""Statistics & analytics — computed from real database rows."""
from collections import defaultdict
from datetime import timedelta

from flask import Blueprint, g, request

from .. import db
from ..jalali import parse_date, to_jalali, utc_to_local, week_start
from ..security import login_required
from ..services import game
from ..util import ok

bp = Blueprint("api_stats", __name__, url_prefix="/api")


@bp.route("/stats")
@login_required
def stats():
    uid = g.user["id"]
    today = game.today()
    end = parse_date(request.args.get("end")) or today
    start = parse_date(request.args.get("start")) or end - timedelta(days=29)
    if start > end:
        start, end = end, start
    if (end - start).days > 730:
        start = end - timedelta(days=730)
    s, e = start.isoformat(), end.isoformat()

    def by_day(sql, params):
        return {r["d"]: r["v"] for r in db.query(sql, params)}

    done = by_day("SELECT completed_date d, COUNT(*) v FROM tasks WHERE user_id=? AND completed_date BETWEEN ? AND ? GROUP BY d", (uid, s, e))
    scheduled = by_day("SELECT scheduled_date d, COUNT(*) v FROM tasks WHERE user_id=? AND scheduled_date BETWEEN ? AND ? "
                       "AND status!='archived' GROUP BY d", (uid, s, e))
    missed = by_day("SELECT scheduled_date d, COUNT(*) v FROM tasks WHERE user_id=? AND scheduled_date BETWEEN ? AND ? AND "
                    "scheduled_date < ? AND completed_at IS NULL AND status!='archived' GROUP BY d", (uid, s, e, today.isoformat()))
    focus = by_day("SELECT local_date d, SUM(actual_min) v FROM focus_sessions WHERE user_id=? AND status='completed' AND "
                   "local_date BETWEEN ? AND ? GROUP BY d", (uid, s, e))
    habit_done = by_day("SELECT l.log_date d, COUNT(*) v FROM habit_logs l JOIN habits h ON h.id=l.habit_id WHERE l.user_id=? "
                        "AND l.value >= h.target_value AND l.log_date BETWEEN ? AND ? GROUP BY d", (uid, s, e))
    xp = by_day("SELECT local_date d, SUM(amount) v FROM xp_transactions WHERE user_id=? AND local_date BETWEEN ? AND ? GROUP BY d", (uid, s, e))
    journal = by_day("SELECT entry_date d, COUNT(*) v FROM journal_entries WHERE user_id=? AND entry_date BETWEEN ? AND ? GROUP BY d", (uid, s, e))

    habits = db.query("SELECT * FROM habits WHERE user_id=? AND status!='archived'", (uid,))
    days = []
    d = start
    while d <= end:
        k = d.isoformat()
        sched = sum(1 for h in habits if game.habit_scheduled(h, d) and (h["created_at"] or "")[:10] <= k and h["status"] == "active")
        days.append({"date": k, "tasks": done.get(k, 0), "scheduled": scheduled.get(k, 0), "missed": missed.get(k, 0),
                     "focus": focus.get(k, 0), "habits": habit_done.get(k, 0), "habits_scheduled": sched,
                     "xp": xp.get(k, 0), "journal": journal.get(k, 0)})
        d += timedelta(days=1)

    weekly = defaultdict(lambda: {"tasks": 0, "focus": 0, "habits": 0, "xp": 0, "missed": 0})
    monthly = defaultdict(lambda: {"tasks": 0, "focus": 0, "habits": 0, "xp": 0, "missed": 0})
    for row in days:
        dd = parse_date(row["date"])
        wk = week_start(dd).isoformat()
        jy, jm, _ = to_jalali(dd.year, dd.month, dd.day)
        mk = "%d-%02d" % (jy, jm)
        for bucket in (weekly[wk], monthly[mk]):
            for key in ("tasks", "focus", "habits", "xp", "missed"):
                bucket[key] += row[key]

    total_sched_habits = sum(r["habits_scheduled"] for r in days)
    totals = {
        "tasks": sum(done.values()), "missed": sum(missed.values()), "focus": sum(focus.values()),
        "habits": sum(habit_done.values()), "xp": sum(xp.values()), "journal": sum(journal.values()),
        "habit_rate": int(100.0 * min(sum(habit_done.values()), total_sched_habits) / total_sched_habits) if total_sched_habits else 0,
        "completion_rate": int(100.0 * sum(done.values()) / max(1, sum(done.values()) + sum(missed.values()))),
        "active_days": sum(1 for r in days if r["tasks"] or r["focus"] or r["habits"] or r["journal"]),
    }

    categories = db.query("SELECT COALESCE(c.name,'بدون دسته') name, COALESCE(c.color,'#858B96') color, COUNT(*) n FROM tasks t "
                          "LEFT JOIN categories c ON c.id=t.category_id WHERE t.user_id=? AND t.completed_date BETWEEN ? AND ? "
                          "GROUP BY c.id ORDER BY n DESC", (uid, s, e))
    hours = [0] * 24
    tz = game.tz_name()
    for r in db.query("SELECT completed_at FROM tasks WHERE user_id=? AND completed_date BETWEEN ? AND ?", (uid, s, e)):
        lt = utc_to_local(r["completed_at"], tz)
        if lt:
            hours[lt.hour] += 1
    xp_sources = db.query("SELECT source_type, SUM(amount) amount FROM xp_transactions WHERE user_id=? AND local_date BETWEEN ? AND ? "
                          "GROUP BY source_type ORDER BY amount DESC", (uid, s, e))
    heat_start = (today - timedelta(days=364)).isoformat()
    heat = db.query("SELECT local_date d, COUNT(*) n FROM activity_logs WHERE user_id=? AND local_date >= ? AND action IN "
                    "('complete','habit_log','focus_completed','create','quest_complete','goal_complete','milestone_done') "
                    "GROUP BY local_date", (uid, heat_start))
    goals = []
    for gl in db.query("SELECT * FROM goals WHERE user_id=? AND status IN ('active','completed') ORDER BY status, target_date", (uid,)):
        goals.append({"id": gl["id"], "title": gl["title"], "status": gl["status"], "progress": game.goal_progress(gl)[0],
                      "color": gl["color"]})
    level_hist = db.query("SELECT level, reached_at, total_xp FROM user_levels WHERE user_id=? ORDER BY level", (uid,))
    cumulative = []
    running = int(db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND local_date < ?", (uid, s)))
    for row in days:
        running += row["xp"]
        cumulative.append(running)
    records = {
        "best_day_tasks": max([r["tasks"] for r in days] or [0]),
        "best_day_focus": max([r["focus"] for r in days] or [0]),
        "best_day_xp": max([r["xp"] for r in days] or [0]),
        "longest_session": db.scalar("SELECT COALESCE(MAX(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed'", (uid,)),
        "best_streak": game.metric("habit_streak"),
        "all_time_tasks": db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_at IS NOT NULL", (uid,)),
        "all_time_focus": db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed'", (uid,)),
    }
    return ok({"start": s, "end": e, "days": days, "weekly": [dict(v, week=k) for k, v in sorted(weekly.items())],
               "monthly": [dict(v, month=k) for k, v in sorted(monthly.items())], "totals": totals,
               "categories": categories, "hours": hours, "xp_sources": xp_sources, "heatmap": {r["d"]: r["n"] for r in heat},
               "goals": goals, "levels": level_hist, "xp_cumulative": cumulative, "records": records,
               "hud": game.level_info(game.total_xp())})
