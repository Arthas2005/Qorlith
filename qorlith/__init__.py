"""QORLITH — Gamified personal life management platform.

App factory. Everything runs on Flask + the Python standard library's sqlite3,
so it can be deployed on shared cPanel hosting (Passenger) without a build step.
"""
import os
import secrets

from flask import Flask, g, request, session

__version__ = "1.0.0"

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def _load_secret_key(instance_path):
    """Use SECRET_KEY from instance/config.py or env; otherwise generate one
    once and keep it in instance/secret_key (never inside public_html)."""
    key_file = os.path.join(instance_path, "secret_key")
    if os.path.exists(key_file):
        with open(key_file, "r", encoding="utf-8") as fh:
            key = fh.read().strip()
            if key:
                return key
    key = secrets.token_hex(32)
    with open(key_file, "w", encoding="utf-8") as fh:
        fh.write(key)
    try:
        os.chmod(key_file, 0o600)
    except OSError:
        pass
    return key


def create_app(test_config=None):
    instance_path = os.environ.get("QORLITH_INSTANCE") or os.path.join(BASE_DIR, "instance")
    app = Flask(
        __name__,
        instance_path=instance_path,
        instance_relative_config=True,
        template_folder=os.path.join(BASE_DIR, "templates"),
        static_folder=os.path.join(BASE_DIR, "static"),
    )
    os.makedirs(app.instance_path, exist_ok=True)
    for sub in ("backups", "uploads", os.path.join("uploads", "avatars")):
        os.makedirs(os.path.join(app.instance_path, sub), exist_ok=True)

    app.config.from_mapping(
        DATABASE=os.path.join(app.instance_path, "qorlith.db"),
        BACKUP_DIR=os.path.join(app.instance_path, "backups"),
        UPLOAD_DIR=os.path.join(app.instance_path, "uploads"),
        BACKUP_KEEP=14,
        MAX_CONTENT_LENGTH=2 * 1024 * 1024,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=False,
        SESSION_COOKIE_NAME="qorlith_session",
        PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 30,
        ALLOW_REGISTRATION=True,
        # Optional AI provider (OpenAI-compatible chat completions endpoint).
        AI_API_KEY="",
        AI_API_BASE="https://api.openai.com/v1",
        AI_MODEL="gpt-4o-mini",
        AI_TIMEOUT=30,
        DEFAULT_TIMEZONE="Asia/Tehran",
        SEND_FILE_MAX_AGE_DEFAULT=60 * 60 * 24 * 7,
    )
    # instance/config.py holds server-side secrets (outside public_html).
    app.config.from_pyfile("config.py", silent=True)
    for key in ("SECRET_KEY", "AI_API_KEY", "AI_API_BASE", "AI_MODEL"):
        if os.environ.get("QORLITH_" + key):
            app.config[key] = os.environ["QORLITH_" + key]
    if test_config:
        app.config.update(test_config)
    if not app.config.get("SECRET_KEY"):
        app.config["SECRET_KEY"] = _load_secret_key(app.instance_path)

    from . import db
    db.init_app(app)

    from .security import init_security
    init_security(app)

    from .blueprints import register_blueprints
    register_blueprints(app)

    from .jalali import register_template_helpers
    register_template_helpers(app)

    @app.context_processor
    def inject_globals():
        return {"app_version": __version__}

    return app
