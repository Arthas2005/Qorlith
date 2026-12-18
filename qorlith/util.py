"""Request validation and JSON response helpers."""
import re

from flask import abort, g, jsonify, request

from .jalali import parse_date

TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")


class ValidationError(Exception):
    def __init__(self, message, field=None, code=None, extra=None):
        super().__init__(message)
        self.message = message
        self.field = field
        self.code = code
        self.extra = extra or {}


def payload():
    data = request.get_json(silent=True)
    if data is None:
        data = request.form.to_dict() if request.form else {}
    if not isinstance(data, dict):
        raise ValidationError("داده ارسالی نامعتبر است.")
    return data


def ok(data=None, status=200, **extra):
    body = {"ok": True, "data": data, "events": g.get("events", [])}
    if g.get("events"):
        from .services.game import level_info, total_xp
        body["hud"] = level_info(total_xp())
    body.update(extra)
    return jsonify(body), status


def fail(message, status=400, **extra):
    body = {"ok": False, "error": message}
    body.update(extra)
    return jsonify(body), status


def text(data, key, max_len=200, required=False, default=""):
    value = data.get(key, default)
    if value is None:
        value = ""
    value = str(value).strip()
    if required and not value:
        raise ValidationError("فیلد «%s» الزامی است." % FIELD_NAMES.get(key, key), key)
    if len(value) > max_len:
        raise ValidationError("متن «%s» بیش از حد طولانی است (حداکثر %d کاراکتر)." % (FIELD_NAMES.get(key, key), max_len), key)
    return value


def integer(data, key, lo, hi, default=None):
    value = data.get(key, default)
    if value in (None, ""):
        return default
    try:
        value = int(float(value))
    except (TypeError, ValueError):
        raise ValidationError("مقدار «%s» باید عدد باشد." % FIELD_NAMES.get(key, key), key)
    if value < lo or value > hi:
        raise ValidationError("مقدار «%s» باید بین %d و %d باشد." % (FIELD_NAMES.get(key, key), lo, hi), key)
    return value


def number(data, key, lo, hi, default=None):
    value = data.get(key, default)
    if value in (None, ""):
        return default
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValidationError("مقدار «%s» باید عدد باشد." % FIELD_NAMES.get(key, key), key)
    if value < lo or value > hi:
        raise ValidationError("مقدار «%s» خارج از محدوده است." % FIELD_NAMES.get(key, key), key)
    return value


def choice(data, key, options, default=None):
    value = data.get(key, default)
    if value in (None, ""):
        return default
    if value not in options:
        raise ValidationError("مقدار «%s» نامعتبر است." % FIELD_NAMES.get(key, key), key)
    return value


def date_field(data, key, default=None):
    value = data.get(key, default)
    if value in (None, ""):
        return None
    d = parse_date(value)
    if d is None or len(str(value)) < 10:
        raise ValidationError("تاریخ «%s» نامعتبر است." % FIELD_NAMES.get(key, key), key)
    return d.isoformat()


def datetime_field(data, key):
    """'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM' (local time)."""
    value = data.get(key)
    if value in (None, ""):
        return None
    value = str(value).strip().replace("T", " ")
    d = parse_date(value[:10])
    if d is None:
        raise ValidationError("تاریخ «%s» نامعتبر است." % FIELD_NAMES.get(key, key), key)
    if len(value) > 10:
        t = value[11:16]
        if not TIME_RE.match(t):
            raise ValidationError("ساعت «%s» نامعتبر است." % FIELD_NAMES.get(key, key), key)
        return "%s %s" % (d.isoformat(), t)
    return d.isoformat()


def time_field(data, key):
    value = data.get(key)
    if value in (None, ""):
        return None
    value = str(value).strip()[:5]
    if not TIME_RE.match(value):
        raise ValidationError("ساعت «%s» نامعتبر است (قالب HH:MM)." % FIELD_NAMES.get(key, key), key)
    return value


def color(data, key, default="#E53945"):
    value = data.get(key) or default
    if not COLOR_RE.match(str(value)):
        raise ValidationError("رنگ نامعتبر است.", key)
    return value.upper()


def boolean(data, key, default=False):
    value = data.get(key, default)
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    return str(value).lower() in ("1", "true", "on", "yes")


def owned(table, row_id, user_id=None):
    """Fetch a row that must belong to the current user, else 404.
    ``table`` comes only from code, never from user input."""
    from . import db
    user_id = user_id or g.user["id"]
    row = db.query("SELECT * FROM %s WHERE id=? AND user_id=?" % table, (row_id, user_id), one=True)
    if row is None:
        abort(404)
    return row


def owned_id_or_none(table, value):
    """Validate an optional foreign key that must belong to the user."""
    from . import db
    if value in (None, "", 0, "0"):
        return None
    try:
        value = int(value)
    except (TypeError, ValueError):
        raise ValidationError("شناسه نامعتبر است.")
    if not db.scalar("SELECT 1 FROM %s WHERE id=? AND user_id=?" % table, (value, g.user["id"]), default=None):
        raise ValidationError("مورد انتخاب‌شده پیدا نشد.")
    return value


FIELD_NAMES = {
    "title": "عنوان", "description": "توضیحات", "notes": "یادداشت", "username": "نام کاربری",
    "password": "رمز عبور", "email": "ایمیل", "priority": "اولویت", "duration_min": "مدت زمان",
    "scheduled_date": "تاریخ برنامه", "deadline": "مهلت", "start_time": "ساعت شروع", "end_time": "ساعت پایان",
    "start_date": "تاریخ شروع", "target_date": "تاریخ هدف", "xp_reward": "پاداش XP", "content": "متن",
    "target_value": "هدف روزانه", "weekly_target": "هدف هفتگی", "unit": "واحد", "name": "نام",
    "planned_min": "مدت جلسه", "display_name": "نام نمایشی", "bio": "توضیحات", "reminder_time": "ساعت یادآوری",
    "daily_capacity_min": "ظرفیت روزانه", "daily_focus_goal_min": "هدف تمرکز روزانه", "value": "مقدار",
}
