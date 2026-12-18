"""Sessions, CSRF, rate limiting, auth decorators and security headers."""
import functools
import hmac
import secrets
import time

from flask import abort, g, jsonify, redirect, request, session, url_for

from . import db

CSRF_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def csrf_token():
    token = session.get("_csrf")
    if not token:
        token = secrets.token_urlsafe(32)
        session["_csrf"] = token
    return token


def _check_csrf():
    sent = request.headers.get("X-CSRF-Token") or request.form.get("_csrf") or ""
    token = session.get("_csrf") or ""
    if not token or not hmac.compare_digest(sent, token):
        if request.path.startswith("/api/"):
            return jsonify(ok=False, error="نشست شما منقضی شده است. صفحه را دوباره بارگذاری کنید.", code="csrf"), 400
        abort(400, description="درخواست نامعتبر (CSRF). صفحه را دوباره بارگذاری کنید.")
    return None


def rate_limit(key, limit, window_sec):
    """Fixed-window limiter stored in SQLite (works on multi-process hosts)."""
    now = int(time.time())
    window = now - (now % window_sec)
    full_key = "%s:%s" % (key, window)
    conn = db.get_db()
    with db.tx():
        row = conn.execute("SELECT count FROM rate_limits WHERE key=?", (full_key,)).fetchone()
        count = (row[0] if row else 0) + 1
        conn.execute(
            "INSERT INTO rate_limits(key, window_start, count) VALUES(?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET count=excluded.count",
            (full_key, window, count),
        )
        if count == 1 and secrets.randbelow(20) == 0:
            conn.execute("DELETE FROM rate_limits WHERE window_start < ?", (now - 86400,))
    return count <= limit


def client_ip():
    # Behind cPanel/Passenger the remote addr is reliable; X-Forwarded-For is
    # only used as a fallback hint and never trusted for auth.
    return request.remote_addr or "0.0.0.0"


def load_user():
    g.user = None
    uid = session.get("uid")
    if not uid:
        return
    user = db.query("SELECT * FROM users WHERE id=?", (uid,), one=True)
    if not user or user["session_version"] != session.get("sv"):
        session.clear()
        return
    settings = db.query("SELECT * FROM user_settings WHERE user_id=?", (uid,), one=True)
    g.user = user
    g.settings = settings or {}


def login_user(user, remember=True):
    session.clear()
    session["uid"] = user["id"]
    session["sv"] = user["session_version"]
    session.permanent = bool(remember)
    csrf_token()


def login_required(view):
    @functools.wraps(view)
    def wrapped(*args, **kwargs):
        if g.get("user") is None:
            if request.path.startswith("/api/"):
                return jsonify(ok=False, error="ابتدا وارد حساب شوید.", code="auth"), 401
            return redirect(url_for("auth.login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


def init_security(app):
    @app.before_request
    def _before():
        g.events = []
        load_user()
        if request.method not in CSRF_SAFE_METHODS:
            resp = _check_csrf()
            if resp is not None:
                return resp
        if g.user is not None and request.method == "GET" and not request.path.startswith("/static"):
            db.maybe_daily_backup()
        return None

    @app.after_request
    def _headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        resp.headers.setdefault("Referrer-Policy", "same-origin")
        resp.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        resp.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; "
            "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        )
        if request.path.startswith("/api/") or (g.get("user") and not request.path.startswith("/static")):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    app.jinja_env.globals["csrf_token"] = csrf_token

    def _wants_json():
        return request.path.startswith("/api/")

    @app.errorhandler(400)
    def _400(e):
        msg = getattr(e, "description", None) or "درخواست نامعتبر است."
        if _wants_json():
            return jsonify(ok=False, error=msg), 400
        return _error_page(400, msg)

    @app.errorhandler(403)
    def _403(e):
        if _wants_json():
            return jsonify(ok=False, error="دسترسی مجاز نیست."), 403
        return _error_page(403, "دسترسی مجاز نیست.")

    @app.errorhandler(404)
    def _404(e):
        if _wants_json():
            return jsonify(ok=False, error="مورد درخواستی پیدا نشد."), 404
        return _error_page(404, "صفحه‌ای که دنبالش بودی پیدا نشد.")

    @app.errorhandler(413)
    def _413(e):
        if _wants_json():
            return jsonify(ok=False, error="حجم فایل بیش از حد مجاز است."), 413
        return _error_page(413, "حجم فایل بیش از حد مجاز است.")

    @app.errorhandler(429)
    def _429(e):
        if _wants_json():
            return jsonify(ok=False, error="تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید."), 429
        return _error_page(429, "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.")

    @app.errorhandler(500)
    def _500(e):
        if _wants_json():
            return jsonify(ok=False, error="خطای داخلی سرور. دوباره تلاش کنید."), 500
        return _error_page(500, "خطای داخلی سرور رخ داد.")


def _error_page(code, message):
    from flask import render_template
    return render_template("error.html", code=code, message=message), code
