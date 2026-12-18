# -*- coding: utf-8 -*-
"""Create a SEPARATE demo account ("demo" / "demo12345", flagged is_demo=1) with sample data.
Never touches real users. Run once:  python seed_demo.py
Delete later from Settings > Account of the demo user, or:  python seed_demo.py --remove
"""
import sys
from datetime import date, timedelta

from qorlith import create_app, db
from qorlith.services import accounts

app = create_app()
with app.app_context():
    row = db.query("SELECT id FROM users WHERE username='demo'", one=True)
    if "--remove" in sys.argv:
        if row:
            accounts.delete_user(row["id"])
            print("Demo user removed.")
        sys.exit(0)
    if row:
        print("Demo user already exists (username: demo)."); sys.exit(0)
    accounts.create_user("demo", "demo12345", "کاربر نمونه", is_demo=True)

c = app.test_client(); T = "demo-tok"
with c.session_transaction() as s:
    s["_csrf"] = T
r = c.post("/login", data={"_csrf": T, "username": "demo", "password": "demo12345"})
with c.session_transaction() as s:
    s["_csrf"] = T
H = {"X-CSRF-Token": T}
def post(u, d):
    j = c.post(u, json=d, headers=H).get_json()
    if "data" not in j: raise SystemExit("API error on %s: %s" % (u, j))
    return j["data"]
today = date.today()
g = post("/api/goals", {"title": "یادگیری پایتون در ۳ ماه", "target_date": str(today + timedelta(days=90)), "category_id": 1})
for i, m in enumerate(["نصب و مبانی", "کار با فایل", "پروژه کوچک"]):
    post(f"/api/goals/{g['id']}/milestones", {"title": m, "due_date": str(today + timedelta(days=30 * (i + 1)))})
for i, (t, st, d) in enumerate([("مطالعه یک فصل", "09:00", 60), ("تمرین کدنویسی", "10:30", 45), ("پیاده‌روی", "17:30", 30), ("مرور یادداشت‌ها", "20:00", 25)]):
    post("/api/tasks", {"title": t, "scheduled_date": str(today), "start_time": st, "duration_min": d, "category_id": i % 4 + 1, "priority": 2 + i % 3, "goal_id": g["id"]})
post("/api/tasks", {"title": "خرید کتاب", "scheduled_date": str(today + timedelta(days=2)), "duration_min": 30})
for h in ["۱۰ دقیقه مطالعه", "نوشیدن آب", "ورزش سبک"]:
    post("/api/habits", {"title": h})
q = post("/api/quests", {"title": "پروژه نهایی درس", "quest_type": "personal"})
post(f"/api/quests/{q['id']}/steps", {"title": "طراحی"})
post("/api/journal", {"title": "روز خوب", "content": "امروز کار را شروع کردم.", "mood": "good"})
print("Demo user created: demo / demo12345  (flagged is_demo, separate from real accounts)")
