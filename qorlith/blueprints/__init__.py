from ..util import ValidationError, fail


def register_blueprints(app):
    from .auth import bp as auth_bp
    from .pages import bp as pages_bp
    from .api_core import bp as core_bp
    from .api_tasks import bp as tasks_bp
    from .api_life import bp as life_bp
    from .api_focus import bp as focus_bp
    from .api_stats import bp as stats_bp
    from .api_ai import bp as ai_bp

    for bp in (auth_bp, pages_bp, core_bp, tasks_bp, life_bp, focus_bp, stats_bp, ai_bp):
        app.register_blueprint(bp)

    @app.errorhandler(ValidationError)
    def _validation(err):
        return fail(err.message, 409 if err.code else 400, field=err.field, code=err.code, **err.extra)
