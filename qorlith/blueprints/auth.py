"""Registration, login, logout."""
import re

from flask import (Blueprint, current_app, flash, g, redirect, render_template, request, session, url_for)
from werkzeug.security import check_password_hash, generate_password_hash

from .. import db
from ..jalali import utc_str, valid_timezone
from ..security import client_ip, login_user, rate_limit
from ..services.accounts import create_user

bp = Blueprint("auth", __name__)

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")
# Dummy hash so failed lookups take the same time as real password checks.
_DUMMY_HASH = generate_password_hash("qorlith-timing-guard")


def _safe_next(target):
    if target and target.startswith("/") and not target.startswith("//") and "\\" not in target:
        return target
    return url_for("pages.command_center")


@bp.route("/login", methods=["GET", "POST"])
def login():
    if g.user:
        return redirect(url_for("pages.command_center"))
    error = None
    username = ""
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()[:64]
        password = request.form.get("password") or ""
        remember = request.form.get("remember") == "on"
        ip_ok = rate_limit("login-ip:" + client_ip(), 20, 600)
        user_ok = rate_limit("login-user:" + username.lower(), 8, 600)
        if not (ip_ok and user_ok):
            error = "تلاش‌های ورود زیاد بود. ۱۰ دقیقه دیگر دوباره امتحان کن."
        else:
            user = db.query("SELECT * FROM users WHERE username=? OR email=?", (username, username), one=True)
            hashed = user["password_hash"] if user else _DUMMY_HASH
            if check_password_hash(hashed, password) and user:
                login_user(user, remember)
                with db.tx():
                    db.execute("UPDATE users SET last_login_at=? WHERE id=?", (utc_str(), user["id"]))
                session["just_logged_in"] = True
                return redirect(_safe_next(request.args.get("next")))
            error = "نام کاربری یا رمز عبور اشتباه است."
    return render_template("auth/login.html", error=error, username=username,
                           allow_register=current_app.config.get("ALLOW_REGISTRATION", True))


@bp.route("/register", methods=["GET", "POST"])
def register():
    if g.user:
        return redirect(url_for("pages.command_center"))
    if not current_app.config.get("ALLOW_REGISTRATION", True):
        return render_template("auth/register.html", closed=True, form={})
    error = None
    form = {}
    if request.method == "POST":
        form = {k: (request.form.get(k) or "").strip() for k in ("username", "display_name", "email", "timezone")}
        password = request.form.get("password") or ""
        password2 = request.form.get("password2") or ""
        if not rate_limit("register-ip:" + client_ip(), 6, 3600):
            error = "تعداد ثبت‌نام از این اتصال زیاد است. بعداً تلاش کن."
        elif not USERNAME_RE.match(form["username"]):
            error = "نام کاربری باید ۳ تا ۳۲ کاراکتر و فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره یا _ باشد."
        elif form["email"] and not EMAIL_RE.match(form["email"]):
            error = "ایمیل معتبر نیست."
        elif len(password) < 8:
            error = "رمز عبور باید حداقل ۸ کاراکتر باشد."
        elif len(password) > 256:
            error = "رمز عبور بیش از حد طولانی است."
        elif password != password2:
            error = "تکرار رمز عبور یکسان نیست."
        elif len(form["display_name"]) > 60:
            error = "نام نمایشی حداکثر ۶۰ کاراکتر است."
        elif db.scalar("SELECT 1 FROM users WHERE username=?", (form["username"],), default=None):
            error = "این نام کاربری قبلاً ثبت شده است."
        elif form["email"] and db.scalar("SELECT 1 FROM users WHERE email=?", (form["email"],), default=None):
            error = "این ایمیل قبلاً ثبت شده است."
        else:
            tz = form["timezone"] if valid_timezone(form["timezone"]) else current_app.config["DEFAULT_TIMEZONE"]
            uid = create_user(form["username"], password, form["display_name"], form["email"] or None, timezone=tz)
            user = db.query("SELECT * FROM users WHERE id=?", (uid,), one=True)
            login_user(user, True)
            session["just_logged_in"] = True
            session["onboarding"] = True
            return redirect(url_for("pages.command_center"))
    return render_template("auth/register.html", error=error, form=form, closed=False)


@bp.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect(url_for("auth.login"))
