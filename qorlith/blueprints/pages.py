"""Server-rendered page shells. Each page is hydrated by its own JS module,
which talks to the JSON API."""
import os

from flask import Blueprint, abort, current_app, g, render_template, send_from_directory, session

from ..security import login_required

bp = Blueprint("pages", __name__)

# key, path, Persian title, HUD code, icon, group
NAV = [
    ("command_center", "/", "مرکز فرماندهی", "COMMAND CENTER", "command", "core"),
    ("planner", "/planner", "برنامه‌ریز روزانه", "DAILY PLANNER", "planner", "core"),
    ("tasks", "/tasks", "مدیریت وظایف", "TASKS", "tasks", "core"),
    ("calendar", "/calendar", "تقویم", "CALENDAR", "calendar", "core"),
    ("quests", "/quests", "مأموریت‌ها", "QUESTS", "quests", "game"),
    ("goals", "/goals", "اهداف", "GOALS", "goals", "core"),
    ("habits", "/habits", "عادت‌ها", "HABITS", "habits", "core"),
    ("focus", "/focus", "اتاق تمرکز", "FOCUS ROOM", "focus", "core"),
    ("journal", "/journal", "ژورنال", "JOURNAL", "journal", "core"),
    ("profile", "/profile", "پروفایل شخصیت", "CHARACTER", "profile", "game"),
    ("skills", "/skills", "درخت مهارت", "SKILL TREE", "skills", "game"),
    ("achievements", "/achievements", "دستاوردها", "ACHIEVEMENTS", "achievements", "game"),
    ("stats", "/stats", "آمار و تحلیل", "STATISTICS", "stats", "game"),
    ("world", "/world", "پیشرفت جهان", "WORLD PROGRESS", "world", "game"),
    ("assistant", "/assistant", "دستیار هوشمند", "AI ASSISTANT", "assistant", "game"),
    ("settings", "/settings", "تنظیمات", "SETTINGS", "settings", "system"),
]


def _make_view(key, title, code):
    @login_required
    def view():
        just_in = session.pop("just_logged_in", False)
        onboarding = session.pop("onboarding", False)
        return render_template("page.html", page=key, page_title=title, page_code=code, nav=NAV,
                               just_logged_in=just_in, onboarding=onboarding)
    view.__name__ = key
    return view


for _key, _path, _title, _code, _icon, _group in NAV:
    bp.add_url_rule(_path, _key, _make_view(_key, _title, _code))


@bp.route("/media/avatar")
@login_required
def avatar():
    name = g.user.get("avatar_path")
    if not name:
        abort(404)
    folder = os.path.join(current_app.config["UPLOAD_DIR"], "avatars")
    resp = send_from_directory(folder, os.path.basename(name), max_age=3600)
    resp.headers["Cache-Control"] = "private, max-age=3600"
    return resp


@bp.route("/healthz")
def healthz():
    return {"ok": True}
