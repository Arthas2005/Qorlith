"""End-to-end backend scenario tests (run: python -m pytest -q tests  or  python tests/test_backend.py)."""
import os, sys, tempfile, json, shutil
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from qorlith import create_app

def make_client():
    tmp = tempfile.mkdtemp()
    os.environ["QORLITH_INSTANCE"] = tmp
    app = create_app({"TESTING": True, "SECRET_KEY": "test"})
    return app, app.test_client(), tmp

class API:
    def __init__(self, c):
        self.c = c
        with c.session_transaction() as s:
            s["_csrf"] = "tok"
    def _h(self): return {"X-CSRF-Token": "tok"}
    def get(self, url):
        r = self.c.get(url); return r.status_code, r.get_json()
    def post(self, url, data=None):
        r = self.c.post(url, json=data or {}, headers=self._h()); return r.status_code, r.get_json()
    def patch(self, url, data):
        r = self.c.patch(url, json=data, headers=self._h()); return r.status_code, r.get_json()
    def delete(self, url):
        r = self.c.delete(url, headers=self._h()); return r.status_code, r.get_json()

def register(c, name):
    with c.session_transaction() as s: s["_csrf"] = "tok"
    r = c.post("/register", data={"_csrf": "tok", "username": name, "display_name": name, "password": "password123",
                                  "password2": "password123", "timezone": "Asia/Tehran"})
    assert r.status_code == 302, r.data[:500]
    with c.session_transaction() as s: s["_csrf"] = "tok"

def xp(api):
    return api.get("/api/me")[1]["data"]["hud"]["total_xp"]

def run():
    app, c, tmp = make_client()
    try:
        # CSRF enforced
        r = c.post("/api/tasks", json={"title": "x"})
        assert r.status_code in (400, 401), r.status_code
        register(c, "alice")
        api = API(c)
        code, me = api.get("/api/me"); assert code == 200 and me["data"]["user"]["username"] == "alice"
        assert xp(api) == 0
        # tasks + XP idempotency
        code, t = api.post("/api/tasks", {"title": "مأموریت دشوار", "difficulty": "hard", "scheduled_date": me["data"]["today"], "duration_min": 60})
        assert code == 201, t
        tid = t["data"]["id"]
        code, r1 = api.post("/api/tasks/%d/complete" % tid); assert code == 200, r1
        assert any(e["type"] == "xp" for e in r1["events"])
        after1 = xp(api)
        code, r2 = api.post("/api/tasks/%d/complete" % tid); assert code == 200
        assert xp(api) == after1, "double complete must not add XP"
        api.post("/api/tasks/%d/uncomplete" % tid)
        base_after_uncomplete = xp(api)
        api.post("/api/tasks/%d/complete" % tid)
        assert xp(api) == after1, "toggle must be net-zero"
        # first mission achievement unlocked once
        code, ach = api.get("/api/achievements")
        fm = [a for a in ach["data"] if a["key"] == "first_mission"][0]
        assert fm["unlocked_at"]
        # delete task keeps XP
        api.delete("/api/tasks/%d" % tid)
        assert xp(api) == after1
        # capacity guard
        today = me["data"]["today"]
        code, big = api.post("/api/tasks", {"title": "big", "scheduled_date": today, "duration_min": 490})
        assert code == 409 and big["code"] == "over_capacity", big
        code, big = api.post("/api/tasks", {"title": "big", "scheduled_date": today, "duration_min": 490, "force": True})
        assert code == 201
        # dependencies + blocked
        _, a = api.post("/api/tasks", {"title": "A"}); _, b = api.post("/api/tasks", {"title": "B", "dependencies": [a["data"]["id"]]})
        code, blocked = api.post("/api/tasks/%d/complete" % b["data"]["id"]); assert code == 409 and blocked["code"] == "blocked"
        code, cyc = api.patch("/api/tasks/%d" % a["data"]["id"], {"dependencies": [b["data"]["id"]]}); assert code == 400, cyc
        # recurrence spawns once
        _, rt = api.post("/api/tasks", {"title": "روزانه", "recurrence": "daily", "scheduled_date": today, "force": True, "subtasks": ["x", "y"], "tags": ["work", "#deep"]})
        rid = rt["data"]["id"]
        assert rt["data"]["tags"] == ["work", "deep"]
        api.post("/api/tasks/%d/complete" % rid); api.post("/api/tasks/%d/uncomplete" % rid); api.post("/api/tasks/%d/complete" % rid)
        code, lst = api.get("/api/tasks?q=روزانه")
        assert lst["data"]["total"] == 2, lst["data"]["total"]
        # archive/restore
        api.post("/api/tasks/%d/status" % a["data"]["id"], {"status": "archived"})
        code, rest = api.post("/api/tasks/%d/restore" % a["data"]["id"]); assert rest["data"]["status"] == "todo"
        # planner & calendar
        code, pl = api.get("/api/planner?date=" + today); assert code == 200 and pl["data"]["planned"] >= 490
        code, cal = api.get("/api/calendar?start=%s&end=%s" % (today, today)); assert code == 200
        # habits & streak
        code, h = api.post("/api/habits", {"title": "آب", "target_value": 8, "unit": "لیوان"}); assert code == 201, h
        hid = h["data"]["id"]
        x0 = xp(api)
        api.post("/api/habits/%d/log" % hid, {"value": 4}); assert xp(api) == x0, "partial value gives no XP"
        api.post("/api/habits/%d/log" % hid, {"value": 8}); x1 = xp(api); assert x1 > x0
        api.post("/api/habits/%d/log" % hid, {"value": 9}); assert xp(api) == x1
        code, hd = api.get("/api/habits/%d" % hid); assert hd["data"]["streak"] == 1, hd["data"]["streak"]
        code, bad = api.post("/api/habits/%d/log" % hid, {"date": "2099-01-01"}); assert code == 400
        # goals
        code, gl = api.post("/api/goals", {"title": "یادگیری پایتون", "milestones": ["مبانی", "پروژه"], "target_date": "2030-01-01"}); assert code == 201, gl
        gid = gl["data"]["id"]
        m = gl["data"]["milestones"][0]
        code, gm = api.patch("/api/milestones/%d" % m["id"], {"done": True}); assert gm["data"]["progress"] == 50
        x2 = xp(api)
        api.post("/api/goals/%d/complete" % gid); x3 = xp(api); assert x3 - x2 >= 150
        api.post("/api/goals/%d/complete" % gid); assert xp(api) == x3
        api.patch("/api/goals/%d" % gid, {"status": "active"}); assert xp(api) < x3
        code, gq = api.post("/api/goals/%d/to-quests" % gid, {"confirmed": True}); assert code == 201, gq
        # quests
        code, q = api.post("/api/quests", {"title": "Q", "difficulty": "easy", "xp_reward": 600, "steps": ["s1", "s2"]}); assert code == 201, q
        assert q["data"]["xp"] <= 60
        qid = q["data"]["id"]
        code, inc = api.post("/api/quests/%d/status" % qid, {"status": "completed"}); assert code == 409
        for s in q["data"]["steps"]:
            api.patch("/api/steps/%d" % s["id"], {"done": True})
        code, qq = api.get("/api/quests/%d" % qid); assert qq["data"]["status"] == "completed", qq["data"]["status"]
        code, ql = api.get("/api/quests"); assert any(x["is_system"] for x in ql["data"]["items"])
        # focus: claims capped by real elapsed time
        code, fs = api.post("/api/focus/start", {"planned_min": 50}); fid = fs["data"]["id"]
        code, ff = api.post("/api/focus/%d/finish" % fid, {"actual_min": 50}); assert ff["data"]["session"]["status"] == "abandoned", ff
        assert ff["data"]["xp"] == 0
        # journal
        code, j = api.post("/api/journal", {"title": "روز خوب", "content": "متن", "mood": "good", "is_private": True}); assert code == 201
        code, jl = api.get("/api/journal"); assert jl["data"]["items"][0]["content"] == ""
        code, mo = api.get("/api/journal/moods"); assert code == 200
        # stats / dashboard / world / skills / profile / ai
        for url in ("/api/stats", "/api/dashboard", "/api/world", "/api/skills", "/api/profile", "/api/assistant/insights",
                    "/api/notifications", "/api/layouts", "/api/search?q=پا", "/api/focus", "/api/tags"):
            code, body = api.get(url); assert code == 200 and body["ok"], (url, code, body)
        code, nt = api.post("/api/notifications/tick", {"since": 0}); assert code == 200
        code, ai = api.post("/api/assistant/ask", {"message": "می‌خواهم طی سه ماه پایتون را یاد بگیرم."}); assert ai["data"]["plan"], ai
        code, nope = api.post("/api/assistant/apply", {"plan": ai["data"]["plan"]}); assert code == 400
        code, ap = api.post("/api/assistant/apply", {"plan": ai["data"]["plan"], "confirmed": True}); assert code == 201 and ap["data"]["tasks"] >= 5
        for msg in ("برنامه امروز را پیشنهاد بده", "آیا هفته‌ام شلوغ است؟", "اولویت‌هایم چیست", "خلاصه هفته", "عادت‌هایم", "سلام"):
            code, r = api.post("/api/assistant/ask", {"message": msg}); assert code == 200 and r["data"]["reply"], msg
        # settings validation
        code, s = api.patch("/api/settings", {"accent": "gold"}); assert code == 400
        code, s = api.patch("/api/settings", {"theme": "light", "xp_config": {"task_easy": 99999}}); assert s["data"]["xp_config"]["task_easy"] == 100
        # layouts
        code, ls = api.get("/api/layouts"); lid = ls["data"][0]["id"]
        code, _ = api.patch("/api/layouts/%d" % lid, {"widgets": [{"id": "eye", "size": "l"}, {"id": "bogus"}]}); assert code == 200
        # export
        r = c.get("/api/account/export"); assert r.status_code == 200 and json.loads(r.data)["format"] == "qorlith-export-v1"
        # ledger never negative overall & level consistency
        code, prof = api.get("/api/profile"); assert prof["data"]["summary"]["level"] >= 1
        # -------- data isolation: second user cannot touch alice's rows
        c2 = app.test_client(); register(c2, "bob"); bob = API(c2)
        for url in ("/api/tasks/%d" % a["data"]["id"], "/api/goals/%d" % gid, "/api/habits/%d" % hid, "/api/quests/%d" % qid,
                    "/api/journal/%d" % j["data"]["id"]):
            assert bob.get(url)[0] == 404, url
        assert bob.patch("/api/tasks/%d" % a["data"]["id"], {"title": "hack"})[0] == 404
        assert bob.delete("/api/habits/%d" % hid)[0] == 404
        code, bt = bob.post("/api/tasks", {"title": "x", "goal_id": gid}); assert code == 400, bt
        assert bob.get("/api/tasks")[1]["data"]["total"] == 0
        # account delete requires password + username
        code, d = bob.post("/api/account/delete", {"password": "wrong", "confirm": "bob"}); assert code == 400
        code, d = bob.post("/api/account/delete", {"password": "password123", "confirm": "bob"}); assert code == 200
        # login rate limit & wrong password
        c3 = app.test_client()
        with c3.session_transaction() as s: s["_csrf"] = "tok"
        r = c3.post("/login", data={"_csrf": "tok", "username": "alice", "password": "nope"}); assert "اشتباه".encode() in r.data
        r = c3.post("/login", data={"_csrf": "tok", "username": "alice", "password": "password123"}); assert r.status_code == 302
        print("ALL BACKEND TESTS PASSED")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

def test_all():
    run()

if __name__ == "__main__":
    run()
