-- QORLITH initial schema. Timestamps are UTC 'YYYY-MM-DD HH:MM:SS';
-- local calendar days are stored as Gregorian 'YYYY-MM-DD' in the user's
-- timezone and shown as Jalali (Shamsi) in the frontend.

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    avatar_path TEXT,
    avatar_glyph TEXT NOT NULL DEFAULT 'eye',
    is_demo INTEGER NOT NULL DEFAULT 0,
    session_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_login_at TEXT
);

CREATE TABLE user_settings (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
    language TEXT NOT NULL DEFAULT 'fa',
    calendar TEXT NOT NULL DEFAULT 'jalali',
    theme TEXT NOT NULL DEFAULT 'dark',
    accent TEXT NOT NULL DEFAULT 'red',
    animations INTEGER NOT NULL DEFAULT 1,
    effects INTEGER NOT NULL DEFAULT 1,
    eye_enabled INTEGER NOT NULL DEFAULT 1,
    sounds INTEGER NOT NULL DEFAULT 1,
    reduced_motion INTEGER NOT NULL DEFAULT 0,
    high_contrast INTEGER NOT NULL DEFAULT 0,
    font_scale INTEGER NOT NULL DEFAULT 100,
    motivational_message TEXT NOT NULL DEFAULT 'هر روز یک فرصت تازه است. از همین‌جا شروع کن.',
    daily_capacity_min INTEGER NOT NULL DEFAULT 480,
    daily_focus_goal_min INTEGER NOT NULL DEFAULT 120,
    pomodoro_min INTEGER NOT NULL DEFAULT 25,
    short_break_min INTEGER NOT NULL DEFAULT 5,
    long_break_min INTEGER NOT NULL DEFAULT 15,
    long_break_every INTEGER NOT NULL DEFAULT 4,
    world_enabled INTEGER NOT NULL DEFAULT 1,
    ai_enabled INTEGER NOT NULL DEFAULT 0,
    ai_consent INTEGER NOT NULL DEFAULT 0,
    journal_private_default INTEGER NOT NULL DEFAULT 0,
    show_tips INTEGER NOT NULL DEFAULT 1,
    notify_prefs TEXT NOT NULL DEFAULT '{}',
    xp_config TEXT NOT NULL DEFAULT '{}',
    level_base INTEGER NOT NULL DEFAULT 100,
    level_exp REAL NOT NULL DEFAULT 1.5,
    updated_at TEXT
);

CREATE TABLE user_dashboard_layouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    widgets TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_layouts_user ON user_dashboard_layouts(user_id);

CREATE TABLE skill_categories (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_fa TEXT NOT NULL,
    color TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE skills (
    key TEXT PRIMARY KEY,
    branch_key TEXT NOT NULL REFERENCES skill_categories(key),
    name TEXT NOT NULL,
    name_fa TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#E53945',
    icon TEXT NOT NULL DEFAULT 'dot',
    skill_key TEXT REFERENCES skills(key),
    sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_categories_user ON categories(user_id);

CREATE TABLE tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    UNIQUE(user_id, name)
);

CREATE TABLE goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    color TEXT NOT NULL DEFAULT '#E53945',
    start_date TEXT,
    target_date TEXT,
    progress_mode TEXT NOT NULL DEFAULT 'auto',
    manual_progress INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_goals_user ON goals(user_id, status);

CREATE TABLE goal_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_milestones_goal ON goal_milestones(goal_id);

CREATE TABLE quests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    qtype TEXT NOT NULL DEFAULT 'personal',
    difficulty TEXT NOT NULL DEFAULT 'medium',
    start_date TEXT,
    deadline TEXT,
    xp_reward INTEGER NOT NULL DEFAULT 50,
    status TEXT NOT NULL DEFAULT 'active',
    progress INTEGER NOT NULL DEFAULT 0,
    parent_id INTEGER REFERENCES quests(id) ON DELETE SET NULL,
    prereq_id INTEGER REFERENCES quests(id) ON DELETE SET NULL,
    goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    objective TEXT,
    objective_target INTEGER,
    period_key TEXT,
    is_system INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_quests_user ON quests(user_id, status);
CREATE UNIQUE INDEX idx_quests_system ON quests(user_id, period_key, objective) WHERE is_system = 1;

CREATE TABLE quest_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quest_id INTEGER NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_steps_quest ON quest_steps(quest_id);

CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    prev_status TEXT,
    priority INTEGER NOT NULL DEFAULT 2,
    difficulty TEXT NOT NULL DEFAULT 'medium',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    goal_id INTEGER REFERENCES goals(id) ON DELETE SET NULL,
    quest_id INTEGER REFERENCES quests(id) ON DELETE SET NULL,
    scheduled_date TEXT,
    start_time TEXT,
    end_time TEXT,
    duration_min INTEGER NOT NULL DEFAULT 30,
    actual_min INTEGER,
    timer_started_at TEXT,
    deadline TEXT,
    recurrence TEXT NOT NULL DEFAULT 'none',
    recurrence_parent_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    completed_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_tasks_user_completed ON tasks(user_id, completed_date);
CREATE INDEX idx_tasks_user_status ON tasks(user_id, status);
CREATE INDEX idx_tasks_user_date ON tasks(user_id, scheduled_date);
CREATE INDEX idx_tasks_user_deadline ON tasks(user_id, deadline);
CREATE INDEX idx_tasks_goal ON tasks(goal_id);
CREATE INDEX idx_tasks_quest ON tasks(quest_id);

CREATE TABLE task_subtasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_subtasks_task ON task_subtasks(task_id);

CREATE TABLE task_tags (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, tag_id)
);

CREATE TABLE task_dependencies (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    depends_on_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, depends_on_id),
    CHECK (task_id <> depends_on_id)
);

CREATE TABLE habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'bolt',
    color TEXT NOT NULL DEFAULT '#E53945',
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    weekdays TEXT NOT NULL DEFAULT '0123456',
    target_value REAL NOT NULL DEFAULT 1,
    unit TEXT NOT NULL DEFAULT '',
    weekly_target INTEGER,
    reminder_time TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_habits_user ON habits(user_id, status);

CREATE TABLE habit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL,
    value REAL NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE (habit_id, log_date)
);
CREATE INDEX idx_habit_logs_user_date ON habit_logs(user_id, log_date);

CREATE TABLE achievements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    name_fa TEXT NOT NULL,
    description TEXT NOT NULL,
    icon TEXT NOT NULL,
    rarity TEXT NOT NULL DEFAULT 'common',
    xp_reward INTEGER NOT NULL DEFAULT 25,
    condition_type TEXT NOT NULL,
    condition_value INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE user_achievements (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id INTEGER NOT NULL REFERENCES achievements(id),
    unlocked_at TEXT NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, achievement_id)
);

-- XP ledger. Never updated or deleted: corrections are new rows.
-- ref_key identifies the source (e.g. 'task:12'); the net sum per ref_key is
-- what makes rewards idempotent and cheat-resistant.
CREATE TABLE xp_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    source_type TEXT NOT NULL,
    ref_key TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_xp_user_ref ON xp_transactions(user_id, ref_key);
CREATE INDEX idx_xp_user_date ON xp_transactions(user_id, local_date);

CREATE TABLE user_levels (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level INTEGER NOT NULL,
    reached_at TEXT NOT NULL,
    total_xp INTEGER NOT NULL,
    PRIMARY KEY (user_id, level)
);

CREATE TABLE user_skills (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    skill_key TEXT NOT NULL REFERENCES skills(key),
    points INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, skill_key)
);

CREATE TABLE skill_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    skill_key TEXT NOT NULL REFERENCES skills(key),
    amount INTEGER NOT NULL,
    ref_key TEXT NOT NULL,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_skilltx_user_ref ON skill_transactions(user_id, ref_key);
CREATE INDEX idx_skilltx_user_skill ON skill_transactions(user_id, skill_key, local_date);

CREATE TABLE focus_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'pomodoro',
    label TEXT NOT NULL DEFAULT '',
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    planned_min INTEGER NOT NULL,
    actual_min INTEGER NOT NULL DEFAULT 0,
    paused_sec INTEGER NOT NULL DEFAULT 0,
    sound TEXT NOT NULL DEFAULT 'off',
    status TEXT NOT NULL DEFAULT 'running',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    local_date TEXT NOT NULL,
    xp_awarded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_focus_user_date ON focus_sessions(user_id, local_date);

CREATE TABLE journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entry_date TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    mood TEXT,
    etype TEXT NOT NULL DEFAULT 'note',
    category TEXT NOT NULL DEFAULT '',
    is_private INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_journal_user_date ON journal_entries(user_id, entry_date);

CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ntype TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    is_read INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, id);
CREATE UNIQUE INDEX idx_notifications_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    remind_at TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_reminders_due ON reminders(user_id, sent, remind_at);

CREATE TABLE rewards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name_fa TEXT NOT NULL,
    description TEXT NOT NULL,
    kind TEXT NOT NULL,
    unlock_type TEXT NOT NULL,
    unlock_value TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE user_rewards (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reward_id INTEGER NOT NULL REFERENCES rewards(id),
    unlocked_at TEXT NOT NULL,
    PRIMARY KEY (user_id, reward_id)
);

CREATE TABLE world_progress (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    base_name TEXT NOT NULL DEFAULT 'ایستگاه QORLITH',
    seen_modules TEXT NOT NULL DEFAULT '[]',
    equipped TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id INTEGER,
    detail TEXT NOT NULL DEFAULT '',
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_activity_user ON activity_logs(user_id, local_date);
CREATE INDEX idx_activity_entity ON activity_logs(user_id, entity_type, entity_id);

CREATE TABLE rate_limits (
    key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
);
