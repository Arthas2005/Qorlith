-- Static game data: skill branches, skills, achievements, unlockable rewards.

INSERT OR IGNORE INTO skill_categories(key, name, name_fa, color, sort) VALUES
 ('knowledge', 'KNOWLEDGE', 'دانش', '#4FC3F7', 1),
 ('discipline', 'DISCIPLINE', 'انضباط', '#E53945', 2),
 ('health', 'HEALTH', 'سلامت', '#5BD68A', 3),
 ('productivity', 'PRODUCTIVITY', 'بهره‌وری', '#FF9F43', 4);

INSERT OR IGNORE INTO skills(key, branch_key, name, name_fa, description, sort) VALUES
 ('study', 'knowledge', 'Study', 'مطالعه', 'کارهای درسی و مطالعه هدفمند', 1),
 ('reading', 'knowledge', 'Reading', 'کتاب‌خوانی', 'خواندن کتاب و مقاله', 2),
 ('learning', 'knowledge', 'Learning', 'یادگیری', 'یادگیری مهارت یا زبان جدید', 3),
 ('research', 'knowledge', 'Research', 'پژوهش', 'تحقیق و جست‌وجوی عمیق', 4),
 ('consistency', 'discipline', 'Consistency', 'استمرار', 'ادامه دادن عادت‌ها و ثبت روزانه', 1),
 ('routine', 'discipline', 'Routine', 'روتین', 'برنامه‌های تکرارشونده', 2),
 ('time_management', 'discipline', 'Time Management', 'مدیریت زمان', 'انجام کارها پیش از مهلت', 3),
 ('self_control', 'discipline', 'Self Control', 'خودکنترلی', 'جلسات تمرکز بدون توقف', 4),
 ('exercise', 'health', 'Exercise', 'ورزش', 'تمرین و فعالیت بدنی', 1),
 ('sleep', 'health', 'Sleep', 'خواب', 'خواب منظم', 2),
 ('fitness', 'health', 'Fitness', 'تناسب اندام', 'اهداف تناسب اندام', 3),
 ('healthy_habits', 'health', 'Healthy Habits', 'عادت‌های سالم', 'تغذیه، آب، استراحت', 4),
 ('focus', 'productivity', 'Focus', 'تمرکز', 'جلسات Focus Room', 1),
 ('deep_work', 'productivity', 'Deep Work', 'کار عمیق', 'جلسات طولانی و کارهای سخت', 2),
 ('project_completion', 'productivity', 'Project Completion', 'تکمیل پروژه', 'تکمیل مأموریت‌ها و اهداف', 3),
 ('organization', 'productivity', 'Organization', 'نظم و سازمان‌دهی', 'برنامه‌ریزی و شکستن کارها', 4);

INSERT OR IGNORE INTO achievements(key, name, name_fa, description, icon, rarity, xp_reward, condition_type, condition_value, sort) VALUES
 ('first_mission', 'First Mission', 'اولین مأموریت', 'اولین کار خود را کامل کن.', 'flag', 'common', 20, 'tasks_completed', 1, 1),
 ('task_hunter', 'Task Hunter', 'شکارچی کارها', '۵۰ کار را کامل کن.', 'target', 'rare', 75, 'tasks_completed', 50, 2),
 ('task_legend', 'Task Legend', 'افسانه اجرا', '۲۵۰ کار را کامل کن.', 'crown', 'legendary', 250, 'tasks_completed', 250, 3),
 ('early_bird', 'Early Bird', 'سحرخیز', '۵ کار را پیش از ساعت ۷ صبح کامل کن.', 'sunrise', 'rare', 60, 'early_completions', 5, 4),
 ('night_owl', 'Night Owl', 'جغد شب', '۵ کار را بعد از ساعت ۲۳ کامل کن.', 'moon', 'rare', 60, 'night_completions', 5, 5),
 ('streak_7', '7 Day Streak', 'استریک ۷ روزه', 'یک عادت را ۷ روز پشت سر هم انجام بده.', 'flame', 'uncommon', 70, 'habit_streak', 7, 6),
 ('streak_30', '30 Day Streak', 'استریک ۳۰ روزه', 'یک عادت را ۳۰ روز پشت سر هم انجام بده.', 'flame', 'epic', 200, 'habit_streak', 30, 7),
 ('first_focus', 'Signal Locked', 'قفل سیگنال', 'اولین جلسه تمرکز را کامل کن.', 'focus', 'common', 20, 'focus_sessions', 1, 8),
 ('deep_diver', 'Deep Diver', 'غواص عمق', 'یک جلسه تمرکز ۹۰ دقیقه‌ای کامل کن.', 'wave', 'rare', 80, 'focus_long_session', 90, 9),
 ('focus_master', 'Focus Master', 'استاد تمرکز', 'در مجموع ۲۰ ساعت تمرکز ثبت کن.', 'eye', 'epic', 200, 'focus_minutes', 1200, 10),
 ('bookworm', 'Bookworm', 'کتاب‌خوان', 'در مهارت کتاب‌خوانی ۱۰۰ امتیاز بگیر.', 'book', 'rare', 80, 'skill:reading', 100, 11),
 ('goal_crusher', 'Goal Crusher', 'درهم‌شکن اهداف', 'اولین هدف خود را کامل کن.', 'summit', 'uncommon', 75, 'goals_completed', 1, 12),
 ('goal_master', 'Goal Architect', 'معمار اهداف', '۵ هدف را کامل کن.', 'summit', 'epic', 200, 'goals_completed', 5, 13),
 ('perfect_week', 'Perfect Week', 'هفته بی‌نقص', '۷ روز پشت سر هم همه عادت‌های برنامه‌ریزی‌شده را انجام بده.', 'shield', 'epic', 150, 'perfect_week', 7, 14),
 ('discipline_master', 'Discipline Master', 'استاد انضباط', 'در شاخه انضباط ۳۰۰ امتیاز جمع کن.', 'shield', 'legendary', 250, 'branch:discipline', 300, 15),
 ('first_quest', 'Quest Accepted', 'مأموریت پذیرفته شد', 'اولین Quest را کامل کن.', 'compass', 'common', 25, 'quests_completed', 1, 16),
 ('quest_veteran', 'Quest Veteran', 'کهنه‌کار مأموریت', '۲۵ Quest را کامل کن.', 'compass', 'rare', 100, 'quests_completed', 25, 17),
 ('epic_finisher', 'Epic Finisher', 'پایان حماسی', 'یک Epic Quest را کامل کن.', 'star', 'epic', 150, 'epic_quests', 1, 18),
 ('chronicler', 'Chronicler', 'وقایع‌نگار', '۳۰ یادداشت در ژورنال بنویس.', 'quill', 'uncommon', 80, 'journal_entries', 30, 19),
 ('first_log', 'Log Opened', 'گشودن دفتر', 'اولین یادداشت ژورنال را بنویس.', 'quill', 'common', 15, 'journal_entries', 1, 20),
 ('habit_builder', 'Habit Builder', 'سازنده عادت', '۱۰۰ بار عادت‌ها را ثبت کن.', 'grid', 'uncommon', 80, 'habit_logs', 100, 21),
 ('level_5', 'Operator', 'اپراتور', 'به سطح ۵ برس.', 'chevron', 'uncommon', 50, 'level', 5, 22),
 ('level_10', 'Vanguard', 'پیشگام', 'به سطح ۱۰ برس.', 'chevron', 'rare', 100, 'level', 10, 23),
 ('level_25', 'Architect', 'معمار', 'به سطح ۲۵ برس.', 'crown', 'legendary', 300, 'level', 25, 24),
 ('world_builder', 'World Builder', 'جهان‌ساز', '۶ ماژول از ایستگاه خود را فعال کن.', 'station', 'rare', 100, 'world_modules', 6, 25);

INSERT OR IGNORE INTO rewards(key, name_fa, description, kind, unlock_type, unlock_value, sort) VALUES
 ('title_rookie', 'تازه‌وارد', 'عنوان پروفایل', 'title', 'level', '1', 1),
 ('accent_orange', 'رنگ تأکیدی نارنجی', 'رنگ Warm Orange برای رابط', 'accent', 'level', '1', 2),
 ('glyph_core', 'آواتار هسته', 'نماد آواتار CORE', 'glyph', 'level', '2', 3),
 ('title_operator', 'اپراتور', 'عنوان پروفایل', 'title', 'level', '3', 4),
 ('accent_cyan', 'رنگ تأکیدی فیروزه‌ای', 'رنگ Cyan Signal', 'accent', 'level', '4', 5),
 ('glyph_visor', 'آواتار وایزر', 'نماد آواتار VISOR', 'glyph', 'level', '5', 6),
 ('title_specialist', 'متخصص', 'عنوان پروفایل', 'title', 'level', '6', 7),
 ('accent_violet', 'رنگ تأکیدی بنفش', 'رنگ Violet Pulse', 'accent', 'level', '7', 8),
 ('glyph_reactor', 'آواتار راکتور', 'نماد آواتار REACTOR', 'glyph', 'level', '8', 9),
 ('title_vanguard', 'پیشگام', 'عنوان پروفایل', 'title', 'level', '10', 10),
 ('accent_gold', 'رنگ تأکیدی طلایی', 'رنگ Gold Protocol', 'accent', 'level', '12', 11),
 ('glyph_crown', 'آواتار تاج', 'نماد آواتار CROWN', 'glyph', 'level', '15', 12),
 ('title_architect', 'معمار', 'عنوان پروفایل', 'title', 'level', '20', 13);
