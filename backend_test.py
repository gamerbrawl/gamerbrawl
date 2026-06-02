"""
Backend tests for StudyFocus auth + chat history.
Tests run against the public preview URL.
"""
import uuid
import requests

BASE_URL = "https://study-ai-hub-69.preview.emergentagent.com/api"

UNIQUE = uuid.uuid4().hex[:8]
SIGNUP_EMAIL = f"tutor_test_user_{UNIQUE}@example.com"
SIGNUP_PASSWORD = "test1234"
SIGNUP_NAME = "Test"

results = []


def record(name, passed, detail=""):
    status = "PASS" if passed else "FAIL"
    print(f"[{status}] {name} -- {detail}")
    results.append({"name": name, "passed": passed, "detail": detail})


def safe_json(resp):
    try:
        return resp.json()
    except Exception:
        return {"_raw": resp.text[:500]}


# ---------------------- AUTH ----------------------
T1 = None
T2 = None
USER_ID = None

r = requests.post(f"{BASE_URL}/auth/email/signup", json={
    "email": SIGNUP_EMAIL,
    "password": SIGNUP_PASSWORD,
    "name": SIGNUP_NAME,
})
ok = r.status_code == 200 and "token" in r.json() and "user" in r.json()
if ok:
    T1 = r.json()["token"]
    USER_ID = r.json()["user"].get("user_id")
record("1. POST /auth/email/signup new email", ok,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.post(f"{BASE_URL}/auth/email/login", json={
    "email": SIGNUP_EMAIL,
    "password": SIGNUP_PASSWORD,
})
ok = r.status_code == 200 and "token" in r.json()
if ok:
    T2 = r.json()["token"]
record("2. POST /auth/email/login correct", ok,
       f"status={r.status_code} token_received={bool(T2)}")

r = requests.post(f"{BASE_URL}/auth/email/login", json={
    "email": SIGNUP_EMAIL,
    "password": "WRONG_password_999",
})
record("3. POST /auth/email/login wrong password -> 401", r.status_code == 401,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.post(f"{BASE_URL}/auth/email/signup", json={
    "email": SIGNUP_EMAIL,
    "password": SIGNUP_PASSWORD,
    "name": SIGNUP_NAME,
})
record("4. POST /auth/email/signup duplicate -> 400", r.status_code == 400,
       f"status={r.status_code} body={safe_json(r)}")

weak_email = f"weakpw_{uuid.uuid4().hex[:8]}@example.com"
r = requests.post(f"{BASE_URL}/auth/email/signup", json={
    "email": weak_email,
    "password": "12345",
    "name": "WeakPw",
})
record("5. POST /auth/email/signup weak password -> 400", r.status_code == 400,
       f"status={r.status_code} body={safe_json(r)}")

assert T2 is not None, "Cannot continue without T2"
r = requests.get(f"{BASE_URL}/auth/me", headers={"Authorization": f"Bearer {T2}"})
ok = r.status_code == 200 and "user" in r.json() and r.json()["user"].get("email") == SIGNUP_EMAIL
record("6. GET /auth/me with Bearer T2 -> 200", ok,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.get(f"{BASE_URL}/auth/me")
record("7. GET /auth/me no auth header -> 401", r.status_code == 401,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.get(f"{BASE_URL}/auth/me", headers={"Authorization": "Bearer invalidtoken"})
record("8. GET /auth/me invalid token -> 401", r.status_code == 401,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.post(f"{BASE_URL}/auth/google/session", json={"session_id": "fake_session_xxx"})
record("9. POST /auth/google/session fake -> 401", r.status_code == 401,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.post(f"{BASE_URL}/auth/apple/session", json={"identity_token": "not_a_jwt"})
record("10. POST /auth/apple/session invalid jwt -> 400", r.status_code == 400,
       f"status={r.status_code} body={safe_json(r)}")


# ---------------------- CHAT HISTORY ----------------------
auth_h = {"Authorization": f"Bearer {T2}"}

r = requests.post(f"{BASE_URL}/chats", headers=auth_h)
ok = r.status_code == 200 and "chat_id" in r.json() and r.json().get("title") == "Nuova chat"
empty_chat_id = r.json().get("chat_id") if r.status_code == 200 else None
record("11. POST /chats -> returns new chat 'Nuova chat'", ok,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.get(f"{BASE_URL}/chats", headers=auth_h)
chats = r.json().get("chats", []) if r.status_code == 200 else []
ok = r.status_code == 200 and any(c.get("chat_id") == empty_chat_id for c in chats)
record("12. GET /chats list includes new chat", ok,
       f"status={r.status_code} count={len(chats)}")

r = requests.post(f"{BASE_URL}/chat", headers=auth_h, json={
    "message": "Ciao tutor!",
    "user_context": None,
}, timeout=90)
ok = r.status_code == 200 and "response" in r.json() and "chat_id" in r.json()
C1 = r.json().get("chat_id") if r.status_code == 200 else None
chat_title_after = r.json().get("chat_title") if r.status_code == 200 else None
title_ok = chat_title_after is not None and "Ciao tutor" in chat_title_after
record("13. POST /chat 'Ciao tutor!' -> response+chat_id+title derived", ok and title_ok,
       f"status={r.status_code} chat_id={C1} title={chat_title_after}")

r = requests.post(f"{BASE_URL}/chat", headers=auth_h, json={
    "message": "Come stai?",
    "chat_id": C1,
}, timeout=90)
ok = r.status_code == 200 and r.json().get("chat_id") == C1
record("14. POST /chat same chat_id 'Come stai?' -> same chat_id", ok,
       f"status={r.status_code} chat_id_returned={r.json().get('chat_id') if r.status_code==200 else None}")

r = requests.get(f"{BASE_URL}/chats/{C1}/messages", headers=auth_h)
msgs = r.json().get("messages", []) if r.status_code == 200 else []
chat_info = r.json().get("chat") if r.status_code == 200 else None
roles = [m.get("role") for m in msgs]
expected_roles = ["user", "assistant", "user", "assistant"]
ok = (
    r.status_code == 200
    and chat_info is not None
    and chat_info.get("chat_id") == C1
    and len(msgs) == 4
    and roles == expected_roles
)
record("15. GET /chats/{C1}/messages -> chat + 4 msgs chronological", ok,
       f"status={r.status_code} count={len(msgs)} roles={roles}")

r = requests.delete(f"{BASE_URL}/chats/{C1}", headers=auth_h)
ok = r.status_code == 200 and r.json().get("ok") is True
record("16. DELETE /chats/{C1} -> {ok:true}", ok,
       f"status={r.status_code} body={safe_json(r)}")

r = requests.get(f"{BASE_URL}/chats/{C1}/messages", headers=auth_h)
record("17. GET /chats/{C1}/messages after delete -> 404", r.status_code == 404,
       f"status={r.status_code}")

r = requests.post(f"{BASE_URL}/chat", json={"message": "Hello no auth"})
record("18. POST /chat no auth -> 401", r.status_code == 401,
       f"status={r.status_code} body={safe_json(r)}")


# ---------------------- REGRESSIONS ----------------------
r = requests.get(f"{BASE_URL}/")
record("19. GET /api/ -> 200", r.status_code == 200 and "message" in r.json(),
       f"status={r.status_code} body={safe_json(r)}")

r = requests.get(f"{BASE_URL}/health")
record("20. GET /api/health -> 200", r.status_code == 200 and r.json().get("status") == "healthy",
       f"status={r.status_code} body={safe_json(r)}")

r = requests.post(f"{BASE_URL}/coach/proactive", json={}, timeout=60)
ok = r.status_code == 200 and "suggestion" in r.json() and isinstance(r.json()["suggestion"], str)
record("21. POST /coach/proactive empty ctx -> 200 + suggestion", ok,
       f"status={r.status_code} suggestion_len={len(r.json().get('suggestion','')) if r.status_code==200 else 0}")


# ---------------------- SUMMARY ----------------------
print("\n" + "=" * 60)
passed = sum(1 for x in results if x["passed"])
total = len(results)
print(f"RESULT: {passed}/{total} passed")
for r_ in results:
    if not r_["passed"]:
        print(f"  FAIL: {r_['name']} :: {r_['detail']}")
print("=" * 60)
