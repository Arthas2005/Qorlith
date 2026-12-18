"""AI Personal Assistant.

* Works fully offline with a built-in rule-based planner (no API, no cost).
* Optionally uses an OpenAI-compatible chat API whose key lives ONLY in
  instance/config.py on the server. Personal data is sent only when the user
  has enabled AI *and* given explicit consent in Settings.
* Nothing is created until the user confirms a proposed plan.
"""
import json
import re
import urllib.error
import urllib.request
from datetime import timedelta

from flask import Blueprint, current_app, g

from .. import db
from ..jalali import fa_digits, format_jalali, parse_date, utc_str
from ..security import login_required, rate_limit
from ..services import game
from ..util import ValidationError, boolean, fail, ok, owned_id_or_none, payload, text

bp = Blueprint("api_ai", __name__, url_prefix="/api/assistant")

DISCLAIMER = "پیشنهادهای دستیار قطعی نیستند و جایگزین مشاوره تخصصی نمی‌شوند؛ قبل از اجرا بررسی‌شان کن."
FA_NUM = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
WORD_NUM = {"یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6, "شیش": 6, "هفت": 7, "هشت": 8, "نه": 9,
            "ده": 10, "دوازده": 12, "یازده": 11}

# Small built-in curricula; anything else gets a generic learning arc.
CURRICULA = {
    "python": ("پایتون", ["نصب و محیط کار، متغیرها و انواع داده", "شرط‌ها و حلقه‌ها", "توابع و ماژول‌ها",
                          "لیست، دیکشنری و مجموعه", "کار با فایل و خطاها", "برنامه‌نویسی شیءگرا",
                          "کتابخانه‌های استاندارد و pip", "پروژه کوچک: ابزار خط فرمان", "وب یا داده (Flask یا pandas)",
                          "تست‌نویسی و Git", "پروژه نهایی", "مرور، رفع اشکال و انتشار پروژه"]),
    "english": ("زبان انگلیسی", ["ارزیابی سطح و هدف‌گذاری", "واژگان پرکاربرد ۱", "گرامر زمان‌ها", "Listening روزانه",
                                  "Speaking با شدوینگ", "واژگان پرکاربرد ۲", "Reading متون کوتاه", "Writing پاراگراف",
                                  "مکالمه موقعیتی", "آزمون تمرینی", "رفع نقاط ضعف", "جمع‌بندی و ارزیابی دوباره"]),
    "fitness": ("تناسب اندام", ["ارزیابی اولیه و برنامه", "عادت پیاده‌روی روزانه", "تمرین قدرتی پایه", "کشش و تحرک",
                                 "افزایش تدریجی شدت", "تمرین هوازی منظم", "تثبیت روتین", "ارزیابی میانی",
                                 "چالش استقامت", "تنوع تمرینی", "تثبیت عادت‌ها", "ارزیابی نهایی"]),
    "reading": ("کتاب‌خوانی", ["انتخاب کتاب و برنامه صفحات", "خواندن روزانه و یادداشت", "خلاصه‌نویسی فصل‌ها",
                                "مرور نکات کلیدی", "بحث یا نوشتن برداشت", "جمع‌بندی و کتاب بعدی"]),
}
KEYWORDS = {"python": ["پایتون", "python"], "english": ["انگلیسی", "english", "زبان"],
            "fitness": ["تناسب", "ورزش", "باشگاه", "fitness", "وزن"], "reading": ["کتاب", "مطالعه کتاب", "خواندن"]}


def _uid():
    return g.user["id"]


def remote_ready():
    s = g.settings
    return bool(current_app.config.get("AI_API_KEY")) and bool(s.get("ai_enabled")) and bool(s.get("ai_consent"))


@bp.route("/status")
@login_required
def status():
    return ok({"remote_configured": bool(current_app.config.get("AI_API_KEY")),
               "enabled": bool(g.settings.get("ai_enabled")), "consent": bool(g.settings.get("ai_consent")),
               "remote_active": remote_ready(), "disclaimer": DISCLAIMER})


# ---------------------------------------------------------------------------
# Local intelligence (no network)
# ---------------------------------------------------------------------------
def _duration(msg):
    m = re.search(r"(\d+|%s)\s*(ماه|هفته|روز)" % "|".join(WORD_NUM), msg.translate(FA_NUM))
    if not m:
        return 30, "روز"
    n = int(m.group(1)) if m.group(1).isdigit() else WORD_NUM[m.group(1)]
    unit = m.group(2)
    days = n * (30 if unit == "ماه" else 7 if unit == "هفته" else 1)
    return max(7, min(365, days)), unit


def _subject(msg):
    low = msg.lower()
    for key, words in KEYWORDS.items():
        if any(w in low for w in words):
            return key
    return None


def _free_title(msg):
    m = re.search(r"(?:می‌?خواهم|میخوام|میخواهم|قصد دارم)\s*(?:طی|در|ظرف)?\s*[^،.]*?(?:ماه|هفته|روز)?\s*(.+?)\s*(?:را|رو)?\s*"
                  r"(?:یاد بگیرم|یادبگیرم|تمام کنم|بخوانم|بسازم|انجام بدهم|انجام بدم|کامل کنم)", msg)
    if m:
        return m.group(1).strip()[:60]
    return msg.strip()[:60]


def plan_goal(msg):
    days, _unit = _duration(msg)
    key = _subject(msg)
    today = game.today()
    if key:
        name, topics = CURRICULA[key]
    else:
        name = _free_title(msg)
        topics = ["تعریف دقیق هدف و منابع", "یادگیری پایه‌ها", "تمرین هدفمند", "پروژه یا خروجی کوچک",
                  "رفع نقاط ضعف", "تمرین پیشرفته", "خروجی نهایی", "مرور و جمع‌بندی"]
    weeks = max(1, days // 7)
    months = max(1, round(days / 30))
    # Monthly phases
    per_phase = max(1, len(topics) // months)
    phases = []
    for i in range(months):
        chunk = topics[i * per_phase:(i + 1) * per_phase] if i < months - 1 else topics[i * per_phase:]
        if not chunk:
            chunk = ["تمرین و تثبیت"]
        due = today + timedelta(days=min(days, (i + 1) * 30))
        phases.append({"title": "ماه %s: %s" % (fa_digits(i + 1), chunk[0]), "due_date": due.isoformat(), "topics": chunk})
    # Weekly plan
    weekly = []
    for w in range(weeks):
        topic = topics[min(len(topics) - 1, int(w * len(topics) / weeks))]
        weekly.append({"week": w + 1, "focus": topic, "start": (today + timedelta(days=7 * w)).isoformat()})
    # Daily activities for the first week (respecting Persian weekend: Friday off)
    tasks = []
    d = today + timedelta(days=1)
    first = weekly[0]["focus"] if weekly else topics[0]
    second = weekly[1]["focus"] if len(weekly) > 1 else first
    patterns = ["مطالعه: %s" % first, "تمرین عملی: %s" % first, "مرور و یادداشت‌برداری", "تمرین: %s" % first,
                "مینی‌پروژه / خروجی کوچک", "پیش‌مطالعه: %s" % second]
    i = 0
    while len(tasks) < 6 and i < 10:
        if d.weekday() != 4:  # skip Friday
            tasks.append({"title": patterns[len(tasks)], "scheduled_date": d.isoformat(), "duration_min": 45,
                          "difficulty": "medium"})
        d += timedelta(days=1)
        i += 1
    goal_title = "یادگیری %s در %s روز" % (name, fa_digits(days)) if key in ("python", "english") else name
    reply = ("برای «%s» یک نقشه %s ماهه پیشنهاد می‌کنم:\n" % (name, fa_digits(months)) +
             "\n".join("• %s (تا %s)" % (p["title"], format_jalali(p["due_date"])) for p in phases) +
             "\n\nبرنامه هفتگی %s هفته دارد و %s فعالیت روزانه برای هفته اول آماده است. "
             "اگر تأیید کنی، هدف، مراحل و کارها ساخته می‌شوند." % (fa_digits(weeks), fa_digits(len(tasks))))
    return {"reply": reply, "plan": {"goal": {"title": goal_title[:160], "target_date": (today + timedelta(days=days)).isoformat(),
                                               "description": "برنامه پیشنهادی دستیار QORLITH"},
                                      "milestones": [{"title": p["title"], "due_date": p["due_date"]} for p in phases],
                                      "weekly": weekly, "tasks": tasks}}


def overload_report(days=7):
    cap = int(g.settings.get("daily_capacity_min") or 480)
    today = game.today()
    out = []
    for i in range(days):
        d = (today + timedelta(days=i)).isoformat()
        planned = db.scalar("SELECT COALESCE(SUM(duration_min),0) FROM tasks WHERE user_id=? AND scheduled_date=? AND status!='archived' "
                            "AND completed_at IS NULL", (_uid(), d))
        count = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND scheduled_date=? AND status!='archived' AND completed_at IS NULL",
                          (_uid(), d))
        out.append({"date": d, "planned": planned, "capacity": cap, "count": count, "overloaded": planned > cap})
    return out


def priority_suggestions(limit=6):
    today = game.today()
    rows = db.query("SELECT id, title, priority, deadline, scheduled_date, difficulty, goal_id FROM tasks WHERE user_id=? AND "
                    "completed_at IS NULL AND status IN ('todo','in_progress','backlog')", (_uid(),))
    scored = []
    for t in rows:
        score = t["priority"] * 10
        if t["deadline"]:
            left = (parse_date(t["deadline"][:10]) - today).days
            score += 40 if left < 0 else max(0, 30 - left * 4)
        if t["scheduled_date"] and t["scheduled_date"] <= today.isoformat():
            score += 15
        if t["goal_id"]:
            score += 8
        scored.append((score, t))
    scored.sort(key=lambda x: -x[0])
    return [dict(t, score=s) for s, t in scored[:limit]]


def weekly_summary():
    today = game.today()
    start = (today - timedelta(days=6)).isoformat()
    uid = _uid()
    tasks = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_date >= ?", (uid, start))
    missed = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND scheduled_date >= ? AND scheduled_date < ? AND completed_at IS NULL "
                       "AND status!='archived'", (uid, start, today.isoformat()))
    focus = db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' AND local_date >= ?", (uid, start))
    habits = db.scalar("SELECT COUNT(*) FROM habit_logs WHERE user_id=? AND log_date >= ?", (uid, start))
    xp = db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND local_date >= ?", (uid, start))
    lines = ["در ۷ روز گذشته %s مأموریت کامل کردی، %s دقیقه تمرکز داشتی، %s بار عادت ثبت کردی و %s XP گرفتی."
             % tuple(fa_digits(x) for x in (tasks, focus, habits, xp))]
    if missed:
        lines.append("%s کار برنامه‌ریزی‌شده انجام نشده؛ شاید بهتر باشد برنامه‌ریزی مجدد شوند یا کوچک‌تر شوند." % fa_digits(missed))
    if focus < 120:
        lines.append("زمان تمرکز کم بوده؛ یک جلسه ۲۵ دقیقه‌ای روزانه شروع خوبی است.")
    return {"text": " ".join(lines), "tasks": tasks, "missed": missed, "focus": focus, "habits": habits, "xp": xp}


def habit_suggestions():
    tips = []
    for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active'", (_uid(),)):
        done = game.habit_done_dates(h["id"], (game.today() - timedelta(days=21)).isoformat())
        sched = [game.today() - timedelta(days=i) for i in range(1, 22) if game.habit_scheduled(h, game.today() - timedelta(days=i))]
        rate = int(100.0 * sum(1 for d in sched if d.isoformat() in done) / len(sched)) if sched else 0
        if sched and rate < 40:
            tips.append("«%s» در ۳ هفته اخیر %s٪ انجام شده. هدف را کوچک‌تر کن یا روزهای کمتری انتخاب کن." % (h["title"], fa_digits(rate)))
        elif rate >= 85 and len(sched) >= 10:
            tips.append("«%s» عالی پیش می‌رود (%s٪). شاید وقت کمی سخت‌تر کردنش باشد." % (h["title"], fa_digits(rate)))
        if not h["reminder_time"] and rate < 70:
            tips.append("برای «%s» یک ساعت یادآوری تنظیم کن." % h["title"])
    if not tips:
        tips.append("هنوز داده کافی برای پیشنهاد درباره عادت‌ها نیست. چند روز ثبت کن تا الگوها مشخص شوند.")
    return tips[:6]


def daily_plan_suggestion():
    today = game.today()
    cap = int(g.settings.get("daily_capacity_min") or 480)
    picks, used = [], 0
    for t in priority_suggestions(15):
        dur = db.scalar("SELECT duration_min FROM tasks WHERE id=?", (t["id"],))
        if used + dur > cap * 0.85:
            continue
        picks.append({"id": t["id"], "title": t["title"], "duration_min": dur})
        used += dur
    # schedule from 09:00 with 10 min buffers
    minute = 9 * 60
    for p in picks:
        p["start_time"] = "%02d:%02d" % (minute // 60, minute % 60)
        minute += p["duration_min"] + 10
        if minute > 22 * 60:
            break
    return {"date": today.isoformat(), "items": picks, "planned": used, "capacity": cap}


def local_answer(msg):
    m = msg.strip()
    if re.search(r"یاد\s?بگیر|یادگیری|learn|تمام کنم|بخوانم|هدف|می‌?خواهم|میخوام", m) and re.search(r"ماه|هفته|روز|\d", m.translate(FA_NUM)):
        return plan_goal(m)
    if re.search(r"شلوغ|ظرفیت|بیش از حد|فشرده", m):
        rep = overload_report()
        over = [r for r in rep if r["overloaded"]]
        if over:
            txt = "این روزها بیش از ظرفیت برنامه دارند:\n" + "\n".join(
                "• %s: %s از %s دقیقه" % (format_jalali(r["date"], True), fa_digits(r["planned"]), fa_digits(r["capacity"])) for r in over)
            txt += "\nپیشنهاد: کارهای کم‌اولویت را به روزهای خلوت‌تر منتقل کن."
        else:
            txt = "در ۷ روز آینده هیچ روزی بیش از ظرفیت نیست. 👌"
        return {"reply": txt, "overload": rep}
    if re.search(r"اولویت|اول چه|کدام کار|چی کار کنم", m):
        pr = priority_suggestions()
        if not pr:
            return {"reply": "کار بازی برای اولویت‌بندی پیدا نکردم."}
        return {"reply": "بر اساس مهلت، اولویت و ارتباط با اهداف، این ترتیب را پیشنهاد می‌کنم:\n" +
                "\n".join("%s. %s" % (fa_digits(i + 1), t["title"]) for i, t in enumerate(pr)), "priorities": pr}
    if re.search(r"خلاصه|گزارش|هفته گذشته|عملکرد", m):
        ws = weekly_summary()
        return {"reply": ws["text"], "summary": ws}
    if re.search(r"عادت", m):
        return {"reply": "\n".join("• " + t for t in habit_suggestions())}
    if re.search(r"برنامه (امروز|روزانه)|امروز چه|برنامه‌ریزی", m):
        plan = daily_plan_suggestion()
        if not plan["items"]:
            return {"reply": "کار بازی برای پیشنهاد برنامه امروز نیست. چند کار اضافه کن."}
        return {"reply": "برنامه پیشنهادی امروز:\n" + "\n".join("• %s — %s (%s دقیقه)" % (fa_digits(i["start_time"]), i["title"],
                fa_digits(i["duration_min"])) for i in plan["items"]) + "\nبا تأیید، این ساعت‌ها روی کارها ثبت می‌شوند.",
                "day_plan": plan}
    today_count = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND scheduled_date=? AND completed_at IS NULL",
                            (_uid(), game.today_str()))
    return {"reply": "امروز %s کار باز داری. می‌توانی بپرسی:\n• «می‌خواهم طی سه ماه پایتون را یاد بگیرم»\n• «برنامه امروز را پیشنهاد بده»\n"
                     "• «آیا هفته‌ام شلوغ است؟»\n• «اولویت‌هایم چیست؟»\n• «خلاصه هفته»\n• «درباره عادت‌هایم پیشنهاد بده»"
                     % fa_digits(today_count)}


# ---------------------------------------------------------------------------
# Remote LLM (optional)
# ---------------------------------------------------------------------------
def remote_answer(msg):
    cfg = current_app.config
    context = {
        "today": game.today_str(),
        "open_tasks": [t["title"] for t in db.query("SELECT title FROM tasks WHERE user_id=? AND completed_at IS NULL AND "
                                                    "status!='archived' ORDER BY priority DESC LIMIT 15", (_uid(),))],
        "goals": [x["title"] for x in db.query("SELECT title FROM goals WHERE user_id=? AND status='active' LIMIT 8", (_uid(),))],
        "capacity_min": g.settings.get("daily_capacity_min"),
    }
    system = ("You are the planning assistant of QORLITH, a Persian life-management app. Answer in Persian, concise. "
              "Never give medical, legal or financial advice as fact. If the user wants to reach a goal, return a plan. "
              "Respond ONLY with JSON: {\"reply\": string, \"plan\": null | {\"goal\": {\"title\": str, \"target_date\": \"YYYY-MM-DD\", "
              "\"description\": str}, \"milestones\": [{\"title\": str, \"due_date\": \"YYYY-MM-DD\"}], \"tasks\": [{\"title\": str, "
              "\"scheduled_date\": \"YYYY-MM-DD\", \"duration_min\": int}]}}. Today is %s." % context["today"])
    body = json.dumps({"model": cfg.get("AI_MODEL"), "temperature": 0.4, "response_format": {"type": "json_object"},
                       "messages": [{"role": "system", "content": system},
                                    {"role": "user", "content": "Context: %s\n\nRequest: %s" % (json.dumps(context, ensure_ascii=False), msg)}]}).encode()
    req = urllib.request.Request(cfg.get("AI_API_BASE", "").rstrip("/") + "/chat/completions", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + cfg["AI_API_KEY"]})
    with urllib.request.urlopen(req, timeout=cfg.get("AI_TIMEOUT", 30)) as resp:
        out = json.loads(resp.read().decode("utf-8"))
    content = out["choices"][0]["message"]["content"]
    parsed = json.loads(content)
    if not isinstance(parsed, dict) or "reply" not in parsed:
        raise ValueError("bad response")
    return {"reply": str(parsed["reply"])[:4000], "plan": _sanitize_plan(parsed.get("plan")) if parsed.get("plan") else None}


def _sanitize_plan(plan):
    if not isinstance(plan, dict):
        return None
    goal = plan.get("goal") or {}
    clean = {"goal": None, "milestones": [], "tasks": [], "weekly": plan.get("weekly") if isinstance(plan.get("weekly"), list) else []}
    if isinstance(goal, dict) and goal.get("title"):
        td = parse_date(goal.get("target_date"))
        clean["goal"] = {"title": str(goal["title"])[:160], "target_date": td.isoformat() if td else None,
                         "description": str(goal.get("description") or "")[:1000]}
    for m in (plan.get("milestones") or [])[:24]:
        if isinstance(m, dict) and m.get("title"):
            dd = parse_date(m.get("due_date"))
            clean["milestones"].append({"title": str(m["title"])[:200], "due_date": dd.isoformat() if dd else None})
    for t in (plan.get("tasks") or [])[:40]:
        if isinstance(t, dict) and t.get("title"):
            dd = parse_date(t.get("scheduled_date"))
            try:
                dur = max(5, min(480, int(t.get("duration_min") or 30)))
            except (TypeError, ValueError):
                dur = 30
            clean["tasks"].append({"title": str(t["title"])[:200], "scheduled_date": dd.isoformat() if dd else None,
                                   "duration_min": dur, "difficulty": t.get("difficulty") if t.get("difficulty") in ("easy", "medium", "hard") else "medium"})
    return clean


@bp.route("/ask", methods=["POST"])
@login_required
def ask():
    data = payload()
    msg = text(data, "message", 1000, required=True)
    if not rate_limit("ai:%d" % _uid(), 40, 3600):
        return fail("تعداد پرسش‌ها در این ساعت زیاد بود. کمی بعد امتحان کن.", 429)
    source = "local"
    result = None
    if remote_ready() and not boolean(data, "local_only"):
        try:
            result = remote_answer(msg)
            source = "remote"
        except (urllib.error.URLError, ValueError, KeyError, TimeoutError, OSError) as exc:
            current_app.logger.warning("AI remote failed: %s", exc)
            result = None
    if result is None:
        result = local_answer(msg)
        if source == "local" and remote_ready():
            result["reply"] = "(اتصال به سرویس هوش مصنوعی برقرار نشد؛ پاسخ از موتور داخلی است.)\n" + result["reply"]
    if result.get("plan"):
        result["plan"] = _sanitize_plan(result["plan"])
    result["source"] = source
    result["disclaimer"] = DISCLAIMER
    return ok(result)


@bp.route("/insights")
@login_required
def insights():
    return ok({"overload": overload_report(), "priorities": priority_suggestions(), "weekly": weekly_summary(),
               "habits": habit_suggestions(), "day_plan": daily_plan_suggestion(), "disclaimer": DISCLAIMER})


@bp.route("/apply", methods=["POST"])
@login_required
def apply_plan():
    """Create the confirmed plan. Requires explicit confirmed=true."""
    data = payload()
    if not boolean(data, "confirmed"):
        raise ValidationError("برای ساخت گروهی موارد، تأیید لازم است.")
    now = utc_str()
    created = {"goal": None, "milestones": 0, "tasks": 0, "scheduled": 0}
    with db.tx():
        if data.get("day_plan"):
            for item in (data["day_plan"].get("items") or [])[:30]:
                tid = owned_id_or_none("tasks", item.get("id"))
                st = str(item.get("start_time") or "")[:5]
                if tid and re.match(r"^\d\d:\d\d$", st):
                    dur = db.scalar("SELECT duration_min FROM tasks WHERE id=?", (tid,))
                    end_min = min(int(st[:2]) * 60 + int(st[3:]) + dur, 1439)
                    db.execute("UPDATE tasks SET scheduled_date=?, start_time=?, end_time=?, updated_at=? WHERE id=?",
                               (game.today_str(), st, "%02d:%02d" % (end_min // 60, end_min % 60), now, tid))
                    created["scheduled"] += 1
            game.log_activity("ai_day_plan", "assistant", None, created["scheduled"])
            return ok(created)
        plan = _sanitize_plan(data.get("plan"))
        if not plan:
            raise ValidationError("طرحی برای ساخت وجود ندارد.")
        goal_id = None
        if plan["goal"]:
            goal_id = db.execute("INSERT INTO goals(user_id, title, description, start_date, target_date, status, created_at, updated_at) "
                                 "VALUES (?,?,?,?,?, 'active', ?,?)", (_uid(), plan["goal"]["title"], plan["goal"]["description"],
                                                                      game.today_str(), plan["goal"]["target_date"], now, now))
            created["goal"] = goal_id
            for i, m in enumerate(plan["milestones"]):
                db.execute("INSERT INTO goal_milestones(goal_id, title, due_date, sort) VALUES (?,?,?,?)", (goal_id, m["title"], m["due_date"], i))
                created["milestones"] += 1
            game.log_activity("create", "goal", goal_id, "AI: " + plan["goal"]["title"])
        for i, t in enumerate(plan["tasks"]):
            db.execute("INSERT INTO tasks(user_id, title, status, difficulty, goal_id, scheduled_date, duration_min, sort_order, "
                       "created_at, updated_at) VALUES (?,?, 'todo', ?,?,?,?,?,?,?)",
                       (_uid(), t["title"], t["difficulty"], goal_id, t["scheduled_date"], t["duration_min"], i, now, now))
            created["tasks"] += 1
        game.log_activity("ai_plan", "assistant", goal_id, created["tasks"])
    return ok(created, 201)
