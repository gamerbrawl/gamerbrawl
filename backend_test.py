"""
Backend tests for PATCH /api/auth/profile endpoint and related flows.
Runs against the public preview URL configured in /app/frontend/.env.
"""
import os
import sys
import json
import time
import uuid
import requests

BASE = "https://study-ai-hub-69.preview.emergentagent.com/api"

results = []  # (name, ok, detail)

def log(name, ok, detail=""):
    icon = "✅" if ok else "❌"
    print(f"{icon} {name} | {detail}")
    results.append((name, ok, detail))


def req(method, path, **kwargs):
    url = f"{BASE}{path}"
    try:
        r = requests.request(method, url, timeout=60, **kwargs)
        return r
    except Exception as e:
        print(f"  ❗ {method} {path} threw: {e}")
        raise


def main():
    rand = uuid.uuid4().hex[:8]
    email = f"profile_test_{rand}@example.com"
    password = "test1234"

    # 1) Signup
    r = req("POST", "/auth/email/signup", json={"email": email, "password": password, "name": "Tester"})
    ok = r.status_code == 200 and "token" in r.json() and r.json().get("user", {}).get("email") == email
    log("1. POST /auth/email/signup → 200 {token,user}", ok, f"status={r.status_code} body={r.text[:200]}")
    if not ok:
        print("FATAL: signup failed; aborting.")
        return summarize()
    T = r.json()["token"]
    headers = {"Authorization": f"Bearer {T}"}

    # 2) GET /auth/me — verify empty profile fields and onboarded=false
    r = req("GET", "/auth/me", headers=headers)
    u = r.json().get("user", {}) if r.status_code == 200 else {}
    expected_empty = (
        u.get("school") in (None, "") and
        u.get("class_year") in (None, "") and
        u.get("avatar_id") in (None, "") and
        (u.get("favorite_subjects") == [] or u.get("favorite_subjects") is None) and
        u.get("study_goals") in (None, "") and
        u.get("onboarded") is False
    )
    log("2. GET /auth/me → empty profile + onboarded=false", r.status_code == 200 and expected_empty,
        f"status={r.status_code} profile_summary={ {k: u.get(k) for k in ['school','class_year','avatar_id','favorite_subjects','study_goals','onboarded']} }")

    # 3) PATCH /auth/profile with full body
    body = {
        "name": "Marco Rossi",
        "avatar_id": "rocket",
        "school": "Liceo Galilei",
        "class_year": "3° Liceo Scientifico",
        "age": 16,
        "city": "Milano",
        "favorite_subjects": ["Matematica", "Fisica", "Storia"],
        "study_goals": "Migliorare in matematica e prepararmi per la maturità"
    }
    r = req("PATCH", "/auth/profile", headers=headers, json=body)
    u = r.json().get("user", {}) if r.status_code == 200 else {}
    expected = (
        r.status_code == 200 and
        u.get("name") == "Marco Rossi" and
        u.get("avatar_id") == "rocket" and
        u.get("school") == "Liceo Galilei" and
        u.get("class_year") == "3° Liceo Scientifico" and
        u.get("age") == 16 and
        u.get("city") == "Milano" and
        u.get("favorite_subjects") == ["Matematica", "Fisica", "Storia"] and
        u.get("study_goals") == "Migliorare in matematica e prepararmi per la maturità" and
        u.get("onboarded") is True
    )
    log("3. PATCH /auth/profile full → 200 reflect all fields + onboarded=true", expected,
        f"status={r.status_code} user={json.dumps(u, ensure_ascii=False)[:400]}")

    # 4) GET /auth/me → persisted
    r = req("GET", "/auth/me", headers=headers)
    u2 = r.json().get("user", {}) if r.status_code == 200 else {}
    persisted = (
        u2.get("name") == "Marco Rossi" and
        u2.get("avatar_id") == "rocket" and
        u2.get("school") == "Liceo Galilei" and
        u2.get("class_year") == "3° Liceo Scientifico" and
        u2.get("age") == 16 and
        u2.get("city") == "Milano" and
        u2.get("favorite_subjects") == ["Matematica", "Fisica", "Storia"] and
        u2.get("study_goals") == "Migliorare in matematica e prepararmi per la maturità" and
        u2.get("onboarded") is True
    )
    log("4. GET /auth/me → all fields persisted", persisted, f"status={r.status_code}")

    # 5) PATCH age=200 → 400
    r = req("PATCH", "/auth/profile", headers=headers, json={"age": 200})
    log("5. PATCH age=200 → 400", r.status_code == 400, f"status={r.status_code} body={r.text[:200]}")

    # 6) PATCH age=4 → 400
    r = req("PATCH", "/auth/profile", headers=headers, json={"age": 4})
    log("6. PATCH age=4 → 400", r.status_code == 400, f"status={r.status_code} body={r.text[:200]}")

    # 7) PATCH avatar_id=null → 200 (no-op since None means not provided)
    r = req("PATCH", "/auth/profile", headers=headers, json={"avatar_id": None})
    u3 = r.json().get("user", {}) if r.status_code == 200 else {}
    avatar_unchanged = u3.get("avatar_id") == "rocket"
    log("7. PATCH avatar_id=null → 200 no-op (avatar unchanged)", r.status_code == 200 and avatar_unchanged,
        f"status={r.status_code} avatar_id={u3.get('avatar_id')}")

    # 8) PATCH without auth → 401
    r = req("PATCH", "/auth/profile", json={"name": "Hacker"})
    log("8. PATCH without auth → 401", r.status_code == 401, f"status={r.status_code} body={r.text[:200]}")

    # 9) PATCH empty body → 200 with current user, no changes
    r = req("PATCH", "/auth/profile", headers=headers, json={})
    u4 = r.json().get("user", {}) if r.status_code == 200 else {}
    unchanged = (
        u4.get("name") == "Marco Rossi" and
        u4.get("avatar_id") == "rocket" and
        u4.get("school") == "Liceo Galilei"
    )
    log("9. PATCH empty body {} → 200 unchanged user", r.status_code == 200 and unchanged,
        f"status={r.status_code}")

    # 10) PATCH overly long study_goals (1000 chars) → truncate to 500
    long_goal = "x" * 1000
    r = req("PATCH", "/auth/profile", headers=headers, json={"study_goals": long_goal})
    u5 = r.json().get("user", {}) if r.status_code == 200 else {}
    sg = u5.get("study_goals") or ""
    r2 = req("GET", "/auth/me", headers=headers)
    sg2 = r2.json().get("user", {}).get("study_goals", "") or ""
    log("10. PATCH study_goals 1000ch → truncated ≤500", r.status_code == 200 and len(sg) <= 500 and len(sg2) <= 500,
        f"status={r.status_code} returned_len={len(sg)} persisted_len={len(sg2)}")

    # Restore study_goals to a reasonable value for the chat test
    req("PATCH", "/auth/profile", headers=headers,
        json={"study_goals": "Migliorare in matematica e prepararmi per la maturità"})

    # 11) POST /chat — AI should reference profile (matematica or liceo or Marco)
    r = req("POST", "/chat", headers=headers, json={"message": "Sai cosa studio?"})
    if r.status_code != 200:
        log("11. POST /chat with profile context → 200 non-empty response", False, f"status={r.status_code} body={r.text[:300]}")
    else:
        body11 = r.json()
        resp_text = (body11.get("response") or "").lower()
        nonempty = len(resp_text) > 10
        mentions = any(kw in resp_text for kw in ["matemat", "fisic", "stori", "liceo", "galilei", "marco", "milano", "3°", "scientifico"])
        log("11. POST /chat → 200 non-empty response (referencing profile)",
            nonempty and mentions,
            f"len={len(resp_text)} mentions_profile={mentions} preview={resp_text[:300]!r}")

    # 12) GET /api/health → 200
    r = req("GET", "/health")
    log("12. GET /health → 200", r.status_code == 200 and r.json().get("status") == "healthy",
        f"status={r.status_code}")

    # 13) POST /coach/proactive empty UserContext → 200 with suggestion
    r = req("POST", "/coach/proactive", json={})
    if r.status_code == 200:
        sug = r.json().get("suggestion")
        log("13. POST /coach/proactive empty → 200 with suggestion", bool(sug and isinstance(sug, str) and len(sug) > 5),
            f"status={r.status_code} sug_preview={(sug or '')[:120]!r}")
    else:
        log("13. POST /coach/proactive empty → 200 with suggestion", False, f"status={r.status_code} body={r.text[:200]}")

    # 14) Email login + GET /api/chats still works
    r = req("POST", "/auth/email/login", json={"email": email, "password": password})
    if r.status_code != 200:
        log("14a. Email login again → 200", False, f"status={r.status_code} body={r.text[:200]}")
    else:
        log("14a. Email login again → 200", True, "OK")
        T2 = r.json()["token"]
        r2 = req("GET", "/chats", headers={"Authorization": f"Bearer {T2}"})
        ok14b = r2.status_code == 200 and isinstance(r2.json().get("chats"), list)
        log("14b. GET /chats with new token → 200 list", ok14b,
            f"status={r2.status_code} chats_count={len(r2.json().get('chats', [])) if r2.status_code==200 else 'n/a'}")

    return summarize()


def summarize():
    print("\n" + "=" * 80)
    print("SUMMARY")
    print("=" * 80)
    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    for name, ok, _ in results:
        print(f"{'✅' if ok else '❌'} {name}")
    print(f"\n{passed}/{total} passed")
    return passed == total


if __name__ == "__main__":
    ok = main()
    sys.exit(0 if ok else 1)
