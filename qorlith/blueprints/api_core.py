"""Core API: bootstrap, settings, profile, account, categories, dashboard
layouts, notifications, search, achievements, skills, world."""
import json
import os
import secrets
from datetime import timedelta

from flask import Blueprint, Response, current_app, g, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from .. import db
from ..jalali import fa_digits, local_now, local_to_utc, parse_date, utc_str, valid_timezone, week_start
from ..security import login_required, rate_limit
from ..services import game
from ..services.accounts import DEFAULT_WIDGETS, delete_user, export_user
from ..util import (ValidationError, boolean, choice, color, fail, integer, number, ok, owned, payload, text)

bp = Blueprint("api_core", __name__, url_prefix="/api")

ACCENTS = {"red": None, "orange": "accent_orange", "cyan": "accent_cyan", "violet": "accent_violet", "gold": "accent_gold"}
GLYPHS = {"eye": None, "core": "glyph_core", "visor": "glyph_visor", "reactor": "glyph_reactor", "crown": "glyph_crown"}
WIDGET_IDS = {"welcome", "character", "missions", "schedule", "quests", "habits", "goals", "focus", "quick",
              "weekly", "eye", "world"}


def unlocked_reward_keys():
    return {r["key"] for r in db.query("SELECT r.key FROM user_rewards ur JOIN rewards r ON r.id=ur.reward_id "
                                       "WHERE ur.user_id=?", (g.user["id"],))}


def public_settings():
    s = dict(g.settings)
    s.pop("user_id", None)
    s["xp_config"] = game.xp_config()
    s["notify_prefs"] = game.notify_prefs()
    s["ai_available"] = bool(current_app.config.get("AI_API_KEY"))
    return s


@bp.route("/me")
@login_required
def me():
    u = g.user
    rewards = unlocked_reward_keys()
    return ok({
        "user": {"id": u["id"], "username": u["username"], "display_name": u["display_name"], "bio": u["bio"],
                 "email": u["email"] or "", "has_avatar": bool(u["avatar_path"]), "avatar_glyph": u["avatar_glyph"],
                 "created_at": u["created_at"], "is_demo": bool(u["is_demo"])},
        "settings": public_settings(),
        "hud": game.level_info(game.total_xp()),
        "unread": db.scalar("SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0", (u["id"],)),
        "categories": db.query("SELECT * FROM categories WHERE user_id=? ORDER BY sort, id", (u["id"],)),
        "tags": db.query("SELECT id, name FROM tags WHERE user_id=? ORDER BY name", (u["id"],)),
        "skills": db.query("SELECT key, branch_key, name, name_fa FROM skills ORDER BY branch_key, sort"),
        "accents": {k: (v is None or v in rewards) for k, v in ACCENTS.items()},
        "glyphs": {k: (v is None or v in rewards) for k, v in GLYPHS.items()},
        "today": game.today_str(),
    })


# ---------------------------------------------------------------------------
# Settings & profile
# ---------------------------------------------------------------------------
@bp.route("/settings", methods=["PATCH"])
@login_required
def update_settings():
    data = payload()
    fields = {}
    flag_keys = ("animations", "effects", "eye_enabled", "sounds", "reduced_motion", "high_contrast",
                 "world_enabled", "ai_enabled", "ai_consent", "journal_private_default", "show_tips")
    for key in flag_keys:
        if key in data:
            fields[key] = 1 if boolean(data, key) else 0
    if "timezone" in data:
        if not valid_timezone(data["timezone"]):
            raise ValidationError("منطقه زمانی نامعتبر است.", "timezone")
        fields["timezone"] = data["timezone"]
    if "theme" in data:
        fields["theme"] = choice(data, "theme", ("dark", "light", "auto"))
    if "language" in data:
        fields["language"] = choice(data, "language", ("fa",))
    if "calendar" in data:
        fields["calendar"] = choice(data, "calendar", ("jalali", "gregorian"))
    if "accent" in data:
        accent = choice(data, "accent", tuple(ACCENTS))
        need = ACCENTS[accent]
        if need and need not in unlocked_reward_keys():
            raise ValidationError("این رنگ هنوز آزاد نشده است.", "accent")
        fields["accent"] = accent
    if "motivational_message" in data:
        fields["motivational_message"] = text(data, "motivational_message", 200)
    ranges = {"font_scale": (85, 130), "daily_capacity_min": (60, 1200), "daily_focus_goal_min": (0, 720),
              "pomodoro_min": (5, 180), "short_break_min": (1, 60), "long_break_min": (5, 90),
              "long_break_every": (2, 10), "level_base": (20, 1000)}
    for key, (lo, hi) in ranges.items():
        if key in data:
            fields[key] = integer(data, key, lo, hi)
    if "level_exp" in data:
        fields["level_exp"] = number(data, "level_exp", 1.0, 2.5)
    if "xp_config" in data and isinstance(data["xp_config"], dict):
        cfg = {}
        for k, v in data["xp_config"].items():
            if k in game.XP_LIMITS:
                lo, hi = game.XP_LIMITS[k]
                try:
                    cfg[k] = max(lo, min(hi, int(v)))
                except (TypeError, ValueError):
                    raise ValidationError("مقدار XP نامعتبر است.")
        fields["xp_config"] = json.dumps(cfg)
    if "notify_prefs" in data and isinstance(data["notify_prefs"], dict):
        prefs = {k: bool(v) for k, v in data["notify_prefs"].items() if k in game.NOTIFY_DEFAULTS}
        fields["notify_prefs"] = json.dumps(prefs)
    if not fields:
        return ok(public_settings())
    fields["updated_at"] = utc_str()
    with db.tx():
        sets = ", ".join("%s=?" % k for k in fields)
        db.execute("UPDATE user_settings SET %s WHERE user_id=?" % sets, list(fields.values()) + [g.user["id"]])
        g.settings = db.query("SELECT * FROM user_settings WHERE user_id=?", (g.user["id"],), one=True)
        if "level_base" in fields or "level_exp" in fields:
            game.check_level()
    return ok(public_settings())


@bp.route("/profile", methods=["GET"])
@login_required
def profile():
    uid = g.user["id"]
    summary = game.character_summary()
    records = {
        "best_streak": game.metric("habit_streak"),
        "longest_focus": game.metric("focus_long_session"),
        "total_focus": game.metric("focus_minutes"),
        "most_tasks_day": db.scalar("SELECT COALESCE(MAX(c),0) FROM (SELECT COUNT(*) c FROM tasks WHERE user_id=? "
                                    "AND completed_date IS NOT NULL GROUP BY completed_date)", (uid,)),
        "best_xp_day": db.scalar("SELECT COALESCE(MAX(s),0) FROM (SELECT SUM(amount) s FROM xp_transactions WHERE user_id=? "
                                 "GROUP BY local_date)", (uid,)),
        "journal_entries": game.metric("journal_entries"),
        "goals_completed": game.metric("goals_completed"),
    }
    return ok({
        "summary": summary,
        "records": records,
        "levels": db.query("SELECT level, reached_at, total_xp FROM user_levels WHERE user_id=? ORDER BY level DESC LIMIT 30", (uid,)),
        "rewards": db.query("SELECT r.*, ur.unlocked_at FROM rewards r LEFT JOIN user_rewards ur ON ur.reward_id=r.id "
                            "AND ur.user_id=? ORDER BY r.sort", (uid,)),
        "achievements": db.query("SELECT a.key, a.name, a.name_fa, a.icon, a.rarity, ua.unlocked_at FROM user_achievements ua "
                                 "JOIN achievements a ON a.id=ua.achievement_id WHERE ua.user_id=? ORDER BY ua.unlocked_at DESC LIMIT 8", (uid,)),
        "skills": db.query("SELECT sc.key, sc.name, sc.name_fa, sc.color, COALESCE(SUM(us.points),0) points FROM skill_categories sc "
                           "LEFT JOIN skills s ON s.branch_key=sc.key LEFT JOIN user_skills us ON us.skill_key=s.key AND us.user_id=? "
                           "GROUP BY sc.key ORDER BY sc.sort", (uid,)),
        "activity": db.query("SELECT action, entity_type, detail, created_at FROM activity_logs WHERE user_id=? "
                             "ORDER BY id DESC LIMIT 15", (uid,)),
        "xp_history": db.query("SELECT amount, source_type, reason, created_at FROM xp_transactions WHERE user_id=? "
                               "ORDER BY id DESC LIMIT 25", (uid,)),
    })


@bp.route("/profile", methods=["PATCH"])
@login_required
def update_profile():
    data = payload()
    fields = {}
    if "display_name" in data:
        fields["display_name"] = text(data, "display_name", 60, required=True)
    if "bio" in data:
        fields["bio"] = text(data, "bio", 400)
    if "avatar_glyph" in data:
        glyph = choice(data, "avatar_glyph", tuple(GLYPHS))
        if GLYPHS[glyph] and GLYPHS[glyph] not in unlocked_reward_keys():
            raise ValidationError("این آواتار هنوز آزاد نشده است.")
        fields["avatar_glyph"] = glyph
    if "email" in data:
        email = text(data, "email", 200)
        if email and db.scalar("SELECT 1 FROM users WHERE email=? AND id!=?", (email, g.user["id"]), default=None):
            raise ValidationError("این ایمیل قبلاً استفاده شده است.")
        fields["email"] = email or None
    if fields:
        with db.tx():
            db.execute("UPDATE users SET %s WHERE id=?" % ", ".join("%s=?" % k for k in fields),
                       list(fields.values()) + [g.user["id"]])
    return ok(fields)


_IMAGE_SIGNATURES = [(b"\x89PNG\r\n\x1a\n", "png"), (b"\xff\xd8\xff", "jpg"), (b"RIFF", "webp"), (b"GIF8", "gif")]


@bp.route("/profile/avatar", methods=["POST"])
@login_required
def upload_avatar():
    if not rate_limit("avatar:%d" % g.user["id"], 10, 3600):
        return fail("تعداد بارگذاری زیاد است.", 429)
    f = request.files.get("avatar")
    if not f:
        raise ValidationError("فایلی انتخاب نشده است.")
    blob = f.read(1024 * 1024 + 1)
    if len(blob) > 1024 * 1024:
        raise ValidationError("حداکثر حجم تصویر ۱ مگابایت است.")
    ext = None
    for sig, e in _IMAGE_SIGNATURES:
        if blob.startswith(sig):
            if e == "webp" and blob[8:12] != b"WEBP":
                continue
            ext = e
    if not ext:
        raise ValidationError("فقط تصاویر PNG، JPG، WEBP یا GIF مجاز هستند.")
    folder = os.path.join(current_app.config["UPLOAD_DIR"], "avatars")
    name = "%d-%s.%s" % (g.user["id"], secrets.token_hex(8), ext)
    with open(os.path.join(folder, name), "wb") as fh:
        fh.write(blob)
    old = g.user.get("avatar_path")
    with db.tx():
        db.execute("UPDATE users SET avatar_path=? WHERE id=?", (name, g.user["id"]))
    if old:
        try:
            os.remove(os.path.join(folder, os.path.basename(old)))
        except OSError:
            pass
    return ok({"has_avatar": True})


@bp.route("/profile/avatar", methods=["DELETE"])
@login_required
def delete_avatar():
    old = g.user.get("avatar_path")
    with db.tx():
        db.execute("UPDATE users SET avatar_path=NULL WHERE id=?", (g.user["id"],))
    if old:
        try:
            os.remove(os.path.join(current_app.config["UPLOAD_DIR"], "avatars", os.path.basename(old)))
        except OSError:
            pass
    return ok({"has_avatar": False})


# ---------------------------------------------------------------------------
# Account
# ---------------------------------------------------------------------------
@bp.route("/account/password", methods=["POST"])
@login_required
def change_password():
    data = payload()
    if not rate_limit("pwd:%d" % g.user["id"], 6, 900):
        return fail("تلاش‌ها زیاد بود. کمی بعد امتحان کن.", 429)
    if not check_password_hash(g.user["password_hash"], data.get("current") or ""):
        raise ValidationError("رمز عبور فعلی درست نیست.", "current")
    new = data.get("new") or ""
    if len(new) < 8 or len(new) > 256:
        raise ValidationError("رمز جدید باید حداقل ۸ کاراکتر باشد.", "new")
    with db.tx():
        db.execute("UPDATE users SET password_hash=?, session_version=session_version+1 WHERE id=?",
                   (generate_password_hash(new), g.user["id"]))
    session["sv"] = g.user["session_version"] + 1
    return ok({"changed": True})


@bp.route("/account/logout-all", methods=["POST"])
@login_required
def logout_all():
    with db.tx():
        db.execute("UPDATE users SET session_version=session_version+1 WHERE id=?", (g.user["id"],))
    session["sv"] = g.user["session_version"] + 1
    return ok({"done": True})


@bp.route("/account/export")
@login_required
def export():
    data = export_user(g.user["id"])
    body = json.dumps(data, ensure_ascii=False, indent=1, default=str)
    return Response(body, mimetype="application/json", headers={
        "Content-Disposition": "attachment; filename=qorlith-export-%s.json" % g.user["username"]})


@bp.route("/account/delete", methods=["POST"])
@login_required
def delete_account():
    data = payload()
    if not rate_limit("del:%d" % g.user["id"], 5, 3600):
        return fail("تلاش‌ها زیاد بود.", 429)
    if not check_password_hash(g.user["password_hash"], data.get("password") or ""):
        raise ValidationError("رمز عبور درست نیست.", "password")
    if (data.get("confirm") or "").strip() != g.user["username"]:
        raise ValidationError("برای تأیید، نام کاربری خود را دقیق وارد کن.", "confirm")
    delete_user(g.user["id"])
    session.clear()
    return ok({"deleted": True})


# ---------------------------------------------------------------------------
# Categories & tags
# ---------------------------------------------------------------------------
@bp.route("/categories", methods=["GET"])
@login_required
def categories():
    return ok(db.query("SELECT * FROM categories WHERE user_id=? ORDER BY sort, id", (g.user["id"],)))


def _category_fields(data):
    skill = data.get("skill_key") or None
    if skill and not db.scalar("SELECT 1 FROM skills WHERE key=?", (skill,), default=None):
        raise ValidationError("مهارت نامعتبر است.")
    return {"name": text(data, "name", 40, required=True), "color": color(data, "color"),
            "icon": text(data, "icon", 20, default="dot") or "dot", "skill_key": skill}


@bp.route("/categories", methods=["POST"])
@login_required
def create_category():
    f = _category_fields(payload())
    if db.scalar("SELECT COUNT(*) FROM categories WHERE user_id=?", (g.user["id"],)) >= 60:
        raise ValidationError("حداکثر ۶۰ دسته‌بندی مجاز است.")
    with db.tx():
        cid = db.execute("INSERT INTO categories(user_id, name, color, icon, skill_key, sort) VALUES (?,?,?,?,?,?)",
                         (g.user["id"], f["name"], f["color"], f["icon"], f["skill_key"], 99))
    return ok(owned("categories", cid), 201)


@bp.route("/categories/<int:cid>", methods=["PATCH"])
@login_required
def update_category(cid):
    owned("categories", cid)
    f = _category_fields(payload())
    with db.tx():
        db.execute("UPDATE categories SET name=?, color=?, icon=?, skill_key=? WHERE id=? AND user_id=?",
                   (f["name"], f["color"], f["icon"], f["skill_key"], cid, g.user["id"]))
    return ok(owned("categories", cid))


@bp.route("/categories/<int:cid>", methods=["DELETE"])
@login_required
def delete_category(cid):
    owned("categories", cid)
    with db.tx():
        db.execute("DELETE FROM categories WHERE id=? AND user_id=?", (cid, g.user["id"]))
    return ok({"deleted": cid})


@bp.route("/tags")
@login_required
def tags():
    return ok(db.query("SELECT t.id, t.name, COUNT(tt.task_id) uses FROM tags t LEFT JOIN task_tags tt ON tt.tag_id=t.id "
                       "WHERE t.user_id=? GROUP BY t.id ORDER BY t.name", (g.user["id"],)))


# ---------------------------------------------------------------------------
# Dashboard layouts
# ---------------------------------------------------------------------------
def _clean_widgets(widgets):
    if not isinstance(widgets, list):
        raise ValidationError("چیدمان نامعتبر است.")
    out, seen = [], set()
    for w in widgets[:30]:
        if not isinstance(w, dict) or w.get("id") not in WIDGET_IDS or w["id"] in seen:
            continue
        seen.add(w["id"])
        out.append({"id": w["id"], "size": w.get("size") if w.get("size") in ("s", "m", "l") else "m",
                    "hidden": bool(w.get("hidden"))})
    for w in DEFAULT_WIDGETS:  # new widgets appear for old layouts
        if w["id"] not in seen:
            out.append(dict(w, hidden=True))
    return out


@bp.route("/layouts")
@login_required
def layouts():
    rows = db.query("SELECT * FROM user_dashboard_layouts WHERE user_id=? ORDER BY id", (g.user["id"],))
    for r in rows:
        r["widgets"] = _clean_widgets(db.jloads(r["widgets"], []))
    return ok(rows)


@bp.route("/layouts", methods=["POST"])
@login_required
def create_layout():
    data = payload()
    name = text(data, "name", 40, required=True)
    widgets = _clean_widgets(data.get("widgets") or DEFAULT_WIDGETS)
    if db.scalar("SELECT COUNT(*) FROM user_dashboard_layouts WHERE user_id=?", (g.user["id"],)) >= 10:
        raise ValidationError("حداکثر ۱۰ چیدمان می‌توانی بسازی.")
    with db.tx():
        db.execute("UPDATE user_dashboard_layouts SET is_active=0 WHERE user_id=?", (g.user["id"],))
        lid = db.execute("INSERT INTO user_dashboard_layouts(user_id, name, widgets, is_active, created_at) VALUES (?,?,?,1,?)",
                         (g.user["id"], name, json.dumps(widgets), utc_str()))
    return ok({"id": lid}, 201)


@bp.route("/layouts/<int:lid>", methods=["PATCH"])
@login_required
def update_layout(lid):
    owned("user_dashboard_layouts", lid)
    data = payload()
    with db.tx():
        if "widgets" in data:
            db.execute("UPDATE user_dashboard_layouts SET widgets=? WHERE id=?", (json.dumps(_clean_widgets(data["widgets"])), lid))
        if "name" in data:
            db.execute("UPDATE user_dashboard_layouts SET name=? WHERE id=?", (text(data, "name", 40, required=True), lid))
    return ok({"id": lid})


@bp.route("/layouts/<int:lid>/activate", methods=["POST"])
@login_required
def activate_layout(lid):
    owned("user_dashboard_layouts", lid)
    with db.tx():
        db.execute("UPDATE user_dashboard_layouts SET is_active=CASE WHEN id=? THEN 1 ELSE 0 END WHERE user_id=?",
                   (lid, g.user["id"]))
    return ok({"id": lid})


@bp.route("/layouts/<int:lid>", methods=["DELETE"])
@login_required
def delete_layout(lid):
    row = owned("user_dashboard_layouts", lid)
    if db.scalar("SELECT COUNT(*) FROM user_dashboard_layouts WHERE user_id=?", (g.user["id"],)) <= 1:
        raise ValidationError("حداقل یک چیدمان باید باقی بماند.")
    with db.tx():
        db.execute("DELETE FROM user_dashboard_layouts WHERE id=?", (lid,))
        if row["is_active"]:
            db.execute("UPDATE user_dashboard_layouts SET is_active=1 WHERE id=(SELECT MIN(id) FROM user_dashboard_layouts "
                       "WHERE user_id=?)", (g.user["id"],))
    return ok({"deleted": lid})


# ---------------------------------------------------------------------------
# Notifications (generated on polling — no cron or daemon needed)
# ---------------------------------------------------------------------------
@bp.route("/notifications")
@login_required
def notifications():
    limit = min(100, max(1, request.args.get("limit", 40, type=int)))
    before = request.args.get("before", type=int)
    sql = "SELECT * FROM notifications WHERE user_id=?"
    params = [g.user["id"]]
    if before:
        sql += " AND id < ?"
        params.append(before)
    if request.args.get("unread") == "1":
        sql += " AND is_read=0"
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    return ok({"items": db.query(sql, params),
               "unread": db.scalar("SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0", (g.user["id"],))})


@bp.route("/notifications/tick", methods=["POST"])
@login_required
def notifications_tick():
    uid = g.user["id"]
    since = payload().get("since") or 0
    try:
        since = int(since)
    except (TypeError, ValueError):
        since = 0
    now = utc_str()
    tz = game.tz_name()
    lnow = local_now(tz)
    today = lnow.date()
    with db.tx():
        for r in db.query("SELECT * FROM reminders WHERE user_id=? AND sent=0 AND remind_at <= ? LIMIT 20", (uid, now)):
            title = None
            if r["entity_type"] == "task":
                title = db.scalar("SELECT title FROM tasks WHERE id=? AND user_id=? AND completed_at IS NULL",
                                  (r["entity_id"], uid), default=None)
            if title:
                game.notify("reminder", "یادآوری: " + title, "زمان انجام این مأموریت رسیده است.", "/planner",
                            dedupe="rem:%d" % r["id"])
            db.execute("UPDATE reminders SET sent=1 WHERE id=?", (r["id"],))
        tomorrow = (today + timedelta(days=1)).isoformat()
        for t in db.query("SELECT id, title, deadline FROM tasks WHERE user_id=? AND completed_at IS NULL AND status NOT IN "
                          "('archived') AND deadline IS NOT NULL AND substr(deadline,1,10) BETWEEN ? AND ? LIMIT 20",
                          (uid, today.isoformat(), tomorrow)):
            game.notify("deadline", "مهلت نزدیک است: " + t["title"],
                        "مهلت این کار %s است." % ("امروز" if t["deadline"][:10] == today.isoformat() else "فردا"),
                        "/tasks", dedupe="deadline:%d:%s" % (t["id"], t["deadline"]))
        for q in db.query("SELECT id, title, deadline FROM quests WHERE user_id=? AND status='active' AND is_system=0 "
                          "AND deadline BETWEEN ? AND ? LIMIT 10", (uid, today.isoformat(), tomorrow)):
            game.notify("quest", "مهلت Quest نزدیک است", q["title"], "/quests", dedupe="qdeadline:%d:%s" % (q["id"], q["deadline"]))
        hm = lnow.strftime("%H:%M")
        for h in db.query("SELECT * FROM habits WHERE user_id=? AND status='active' AND reminder_time IS NOT NULL "
                          "AND reminder_time <= ?", (uid, hm)):
            if game.habit_scheduled(h, today) and not db.scalar(
                    "SELECT 1 FROM habit_logs WHERE habit_id=? AND log_date=?", (h["id"], today.isoformat()), default=None):
                game.notify("habit", "یادآوری عادت: " + h["title"], "هنوز برای امروز ثبت نشده — هر وقت آماده بودی.",
                            "/habits", dedupe="habit:%d:%s" % (h["id"], today.isoformat()))
        _weekly_summary(uid, today)
    items = db.query("SELECT * FROM notifications WHERE user_id=? AND id > ? ORDER BY id DESC LIMIT 10", (uid, since))
    unread = db.scalar("SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0", (uid,))
    last_id = db.scalar("SELECT COALESCE(MAX(id),0) FROM notifications WHERE user_id=?", (uid,))
    return ok({"items": items, "unread": unread, "last_id": last_id,
               "browser": game.notify_prefs().get("browser", False)})


def _weekly_summary(uid, today):
    ws = week_start(today)
    prev_start, prev_end = ws - timedelta(days=7), ws - timedelta(days=1)
    created = parse_date(g.user["created_at"][:10])
    if not created or created > prev_end:
        return
    s, e = prev_start.isoformat(), prev_end.isoformat()
    tasks = db.scalar("SELECT COUNT(*) FROM tasks WHERE user_id=? AND completed_date BETWEEN ? AND ?", (uid, s, e))
    focus = db.scalar("SELECT COALESCE(SUM(actual_min),0) FROM focus_sessions WHERE user_id=? AND status='completed' "
                      "AND local_date BETWEEN ? AND ?", (uid, s, e))
    habits = db.scalar("SELECT COUNT(*) FROM habit_logs WHERE user_id=? AND log_date BETWEEN ? AND ?", (uid, s, e))
    xp = db.scalar("SELECT COALESCE(SUM(amount),0) FROM xp_transactions WHERE user_id=? AND local_date BETWEEN ? AND ?", (uid, s, e))
    body = "هفته گذشته: %s مأموریت، %s دقیقه تمرکز، %s ثبت عادت و %s XP." % tuple(fa_digits(x) for x in (tasks, focus, habits, xp))
    game.notify("weekly", "گزارش هفتگی آماده است", body, "/stats", dedupe="weekly:" + ws.isoformat())


@bp.route("/notifications/<int:nid>/read", methods=["POST"])
@login_required
def read_notification(nid):
    owned("notifications", nid)
    with db.tx():
        db.execute("UPDATE notifications SET is_read=1 WHERE id=?", (nid,))
    return ok({"id": nid})


@bp.route("/notifications/read-all", methods=["POST"])
@login_required
def read_all():
    with db.tx():
        db.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (g.user["id"],))
    return ok({"done": True})


@bp.route("/notifications/<int:nid>", methods=["DELETE"])
@login_required
def delete_notification(nid):
    owned("notifications", nid)
    with db.tx():
        db.execute("DELETE FROM notifications WHERE id=?", (nid,))
    return ok({"deleted": nid})


# ---------------------------------------------------------------------------
# Global search (command palette)
# ---------------------------------------------------------------------------
@bp.route("/search")
@login_required
def search():
    q = (request.args.get("q") or "").strip()[:80]
    if len(q) < 1:
        return ok({"tasks": [], "goals": [], "quests": [], "habits": [], "journal": []})
    like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    uid = g.user["id"]
    esc = " ESCAPE '\\'"
    return ok({
        "tasks": db.query("SELECT id, title, status, scheduled_date FROM tasks WHERE user_id=? AND (title LIKE ?%s OR description LIKE ?%s) "
                          "ORDER BY updated_at DESC LIMIT 6" % (esc, esc), (uid, like, like)),
        "goals": db.query("SELECT id, title, status FROM goals WHERE user_id=? AND title LIKE ?%s LIMIT 4" % esc, (uid, like)),
        "quests": db.query("SELECT id, title, status, qtype FROM quests WHERE user_id=? AND title LIKE ?%s ORDER BY id DESC LIMIT 4" % esc, (uid, like)),
        "habits": db.query("SELECT id, title, status FROM habits WHERE user_id=? AND title LIKE ?%s LIMIT 4" % esc, (uid, like)),
        "journal": db.query("SELECT id, title, entry_date FROM journal_entries WHERE user_id=? AND is_private=0 AND "
                            "(title LIKE ?%s OR content LIKE ?%s) ORDER BY entry_date DESC LIMIT 4" % (esc, esc), (uid, like, like)),
    })


# ---------------------------------------------------------------------------
# Achievements / skills / world
# ---------------------------------------------------------------------------
@bp.route("/achievements")
@login_required
def achievements():
    uid = g.user["id"]
    rows = db.query("SELECT a.*, ua.unlocked_at FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id=a.id "
                    "AND ua.user_id=? ORDER BY a.sort", (uid,))
    cache = {}
    for r in rows:
        current = game.metric(r["condition_type"], r["condition_value"], cache)
        r["current"] = min(current, r["condition_value"])
        r["progress"] = 100 if r["unlocked_at"] else min(99, int(100.0 * current / max(1, r["condition_value"])))
    return ok(rows)


@bp.route("/skills")
@login_required
def skills():
    uid = g.user["id"]
    branches = db.query("SELECT * FROM skill_categories ORDER BY sort")
    skill_rows = db.query("SELECT s.*, COALESCE(us.points,0) points FROM skills s LEFT JOIN user_skills us "
                          "ON us.skill_key=s.key AND us.user_id=? ORDER BY s.branch_key, s.sort", (uid,))
    since = (game.today() - timedelta(days=29)).isoformat()
    hist = db.query("SELECT skill_key, local_date, SUM(amount) amount FROM skill_transactions WHERE user_id=? AND local_date>=? "
                    "GROUP BY skill_key, local_date ORDER BY local_date", (uid, since))
    for s in skill_rows:
        s["level"] = game.skill_level(s["points"])
        s["next_at"] = 20 * (s["level"] + 1) ** 2
        s["prev_at"] = 20 * s["level"] ** 2
        s["history"] = [h for h in hist if h["skill_key"] == s["key"]]
    for b in branches:
        b["points"] = sum(s["points"] for s in skill_rows if s["branch_key"] == b["key"])
        b["level"] = game.skill_level(b["points"] / 2)
    return ok({"branches": branches, "skills": skill_rows})


@bp.route("/world")
@login_required
def world():
    state = game.world_state()
    row = db.query("SELECT * FROM world_progress WHERE user_id=?", (g.user["id"],), one=True) or {}
    seen = set(db.jloads(row.get("seen_modules"), []) or [])
    for m in state["modules"]:
        m["new"] = m["unlocked"] and m["key"] not in seen
    state["base_name"] = row.get("base_name") or "ایستگاه QORLITH"
    state["enabled"] = bool(g.settings.get("world_enabled", 1))
    return ok(state)


@bp.route("/world", methods=["PATCH"])
@login_required
def update_world():
    data = payload()
    with db.tx():
        if "base_name" in data:
            db.execute("UPDATE world_progress SET base_name=?, updated_at=? WHERE user_id=?",
                       (text(data, "base_name", 40, required=True), utc_str(), g.user["id"]))
        if data.get("mark_seen"):
            keys = [m["key"] for m in game.world_state()["modules"] if m["unlocked"]]
            db.execute("UPDATE world_progress SET seen_modules=?, updated_at=? WHERE user_id=?",
                       (json.dumps(keys), utc_str(), g.user["id"]))
    return ok({"saved": True})
