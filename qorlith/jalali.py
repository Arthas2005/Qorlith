"""Jalali (Shamsi) <-> Gregorian conversion and user-timezone helpers.

Conversion uses the Borkowski / jalaali-js arithmetic algorithm (exact for
years -61..3177). The same algorithm is mirrored in static/js/core.js.
"""
from datetime import date, datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # Python < 3.9
    ZoneInfo = None

BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060,
          2097, 2192, 2262, 2324, 2394, 2456, 3178]

MONTHS_FA = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
             "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"]
# Python weekday(): Monday=0 ... Sunday=6
WEEKDAYS_FA = ["دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه", "یکشنبه"]
FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def _div(a, b):
    return int(a / b)


def _mod(a, b):
    return a - int(a / b) * b


def _jal_cal(jy):
    gy = jy + 621
    leap_j = -14
    jp = BREAKS[0]
    jump = 0
    if jy < jp or jy >= BREAKS[-1]:
        raise ValueError("Invalid Jalali year %s" % jy)
    for jm in BREAKS[1:]:
        jump = jm - jp
        if jy < jm:
            break
        leap_j += _div(jump, 33) * 8 + _div(_mod(jump, 33), 4)
        jp = jm
    n = jy - jp
    leap_j += _div(n, 33) * 8 + _div(_mod(n, 33) + 3, 4)
    if _mod(jump, 33) == 4 and jump - n == 4:
        leap_j += 1
    leap_g = _div(gy, 4) - _div((_div(gy, 100) + 1) * 3, 4) - 150
    march = 20 + leap_j - leap_g
    if jump - n < 6:
        n = n - jump + _div(jump + 4, 33) * 33
    leap = _mod(_mod(n + 1, 33) - 1, 4)
    if leap == -1:
        leap = 4
    return leap, gy, march


def _g2d(gy, gm, gd):
    d = _div((gy + _div(gm - 8, 6) + 100100) * 1461, 4) + _div(153 * _mod(gm + 9, 12) + 2, 5) + gd - 34840408
    d = d - _div(_div(gy + 100100 + _div(gm - 8, 6), 100) * 3, 4) + 752
    return d


def _d2g(jdn):
    j = 4 * jdn + 139361631
    j = j + _div(_div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
    i = _div(_mod(j, 1461), 4) * 5 + 308
    gd = _div(_mod(i, 153), 5) + 1
    gm = _mod(_div(i, 153), 12) + 1
    gy = _div(j, 1461) - 100100 + _div(8 - gm, 6)
    return gy, gm, gd


def _j2d(jy, jm, jd):
    _leap, gy, march = _jal_cal(jy)
    return _g2d(gy, 3, march) + (jm - 1) * 31 - _div(jm, 7) * (jm - 7) + jd - 1


def _d2j(jdn):
    gy = _d2g(jdn)[0]
    jy = gy - 621
    leap, _gy, march = _jal_cal(jy)
    jdn1f = _g2d(gy, 3, march)
    k = jdn - jdn1f
    if k >= 0:
        if k <= 185:
            return jy, 1 + _div(k, 31), _mod(k, 31) + 1
        k -= 186
    else:
        jy -= 1
        k += 179
        if leap == 1:
            k += 1
    return jy, 7 + _div(k, 30), _mod(k, 30) + 1


def to_jalali(gy, gm, gd):
    return _d2j(_g2d(gy, gm, gd))


def to_gregorian(jy, jm, jd):
    return _d2g(_j2d(jy, jm, jd))


def is_leap_jalali(jy):
    return _jal_cal(jy)[0] == 0


def jalali_month_length(jy, jm):
    if jm <= 6:
        return 31
    if jm <= 11:
        return 30
    return 30 if is_leap_jalali(jy) else 29


def fa_digits(value):
    return str(value).translate(FA_DIGITS)


def parse_date(value):
    """'YYYY-MM-DD' -> date, or None."""
    if not value:
        return None
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def format_jalali(d, with_weekday=False, digits=True):
    if isinstance(d, str):
        d = parse_date(d)
    if d is None:
        return ""
    jy, jm, jd = to_jalali(d.year, d.month, d.day)
    text = "%d %s %d" % (jd, MONTHS_FA[jm - 1], jy)
    if with_weekday:
        text = WEEKDAYS_FA[d.weekday()] + " " + text
    return fa_digits(text) if digits else text


# --------------------------------------------------------------------------
# Timezones
# --------------------------------------------------------------------------
_FALLBACK_OFFSETS = {"Asia/Tehran": 210, "UTC": 0}


def get_tz(name):
    name = name or "Asia/Tehran"
    if ZoneInfo is not None:
        try:
            return ZoneInfo(name)
        except Exception:
            pass
    return timezone(timedelta(minutes=_FALLBACK_OFFSETS.get(name, 210)))


def valid_timezone(name):
    if not name or len(name) > 64:
        return False
    if ZoneInfo is None:
        return name in _FALLBACK_OFFSETS
    try:
        ZoneInfo(name)
        return True
    except Exception:
        return False


def now_utc():
    return datetime.now(timezone.utc)


def local_now(tz_name):
    return now_utc().astimezone(get_tz(tz_name))


def local_today(tz_name):
    return local_now(tz_name).date()


def utc_str(dt=None):
    dt = dt or now_utc()
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def parse_utc(value):
    if not value:
        return None
    try:
        return datetime.strptime(value[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def local_to_utc(local_date, local_time, tz_name):
    """('YYYY-MM-DD', 'HH:MM') in user tz -> UTC string."""
    try:
        naive = datetime.strptime("%s %s" % (local_date, local_time or "09:00"), "%Y-%m-%d %H:%M")
    except ValueError:
        return None
    aware = naive.replace(tzinfo=get_tz(tz_name))
    return utc_str(aware)


def utc_to_local(value, tz_name):
    dt = parse_utc(value)
    return dt.astimezone(get_tz(tz_name)) if dt else None


def week_start(d):
    """Persian week starts on Saturday (Python weekday 5)."""
    return d - timedelta(days=(d.weekday() - 5) % 7)


def jalali_month_bounds(d):
    jy, jm, _jd = to_jalali(d.year, d.month, d.day)
    start = date(*to_gregorian(jy, jm, 1))
    end = start + timedelta(days=jalali_month_length(jy, jm) - 1)
    return start, end


def register_template_helpers(app):
    app.jinja_env.filters["jdate"] = lambda v: format_jalali(v)
    app.jinja_env.filters["fa"] = fa_digits
