"""
Backend tests for StudyFocus - Virtual Tutor functionality.
Tests against EXPO_PUBLIC_BACKEND_URL from frontend/.env.
"""
import os
import re
import base64
import io
import uuid
import json
import requests
from pathlib import Path

# Load BACKEND_URL from frontend/.env
ENV_PATH = Path("/app/frontend/.env")
BACKEND_URL = None
for line in ENV_PATH.read_text().splitlines():
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BACKEND_URL = line.split("=", 1)[1].strip().strip('"')
        break

assert BACKEND_URL, "EXPO_PUBLIC_BACKEND_URL not found"
API = BACKEND_URL.rstrip("/") + "/api"
print(f"Using API base: {API}")

results = []

def record(name, ok, details=""):
    status = "PASS" if ok else "FAIL"
    results.append((name, ok, details))
    print(f"\n[{status}] {name}")
    if details:
        print(details[:2000])

def make_small_png_base64(color=(255, 0, 0)):
    """Generate a small valid PNG. Try PIL, else fallback to a precomputed 1x1 PNG."""
    try:
        from PIL import Image
        img = Image.new("RGB", (16, 16), color)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return base64.b64encode(buf.getvalue()).decode()
    except Exception:
        png_1x1 = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
            b"\x00\x00\x00\x03\x00\x01\xa3\x83;\xc5\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        return base64.b64encode(png_1x1).decode()


# ---------- Regression ----------
def test_root():
    r = requests.get(f"{API}/", timeout=30)
    ok = r.status_code == 200 and "message" in r.json()
    record("GET /api/", ok, f"status={r.status_code} body={r.text[:200]}")

def test_health():
    r = requests.get(f"{API}/health", timeout=30)
    ok = r.status_code == 200 and r.json().get("status") == "healthy"
    record("GET /api/health", ok, f"status={r.status_code} body={r.text[:200]}")

# ---------- /api/chat scenarios ----------
KEYWORDS_BREAK = ["pausa", "riposo", "stacca", "respiro", "5 minuti", "10 minuti", "occhi", "rigenera", "stretch"]
KEYWORDS_OUTDOOR = ["aria", "passeggiata", "fuori", "uscire", "esci", "stacca", "camminata", "sport", "amici", "uscita", "boccata"]

def contains_any(text, kws):
    t = text.lower()
    return [k for k in kws if k.lower() in t]

def post_chat(payload, timeout=120):
    return requests.post(f"{API}/chat", json=payload, timeout=timeout)

def test_chat_break_suggestion():
    session = f"test_{uuid.uuid4().hex[:8]}"
    payload = {
        "message": "Sto studiando intensamente. Come va?",
        "session_id": session,
        "user_context": {
            "total_points": 80,
            "total_study_seconds": 12000,
            "current_session_seconds": 3900,
            "is_studying": True,
            "blocked_apps": ["Instagram", "TikTok"],
            "screen_time_today_seconds": 1800,
            "last_study_session_minutes": 65,
        },
    }
    r = post_chat(payload)
    if r.status_code != 200:
        record("Chat (a) long study session → break", False,
               f"sent_keys={list(payload.keys())}\nstatus={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    resp_text = body.get("response", "")
    hits = contains_any(resp_text, KEYWORDS_BREAK)
    ok = bool(hits) and body.get("session_id") == session
    record("Chat (a) long study session → break",
           ok,
           f"keywords_matched={hits}\nresponse_excerpt={resp_text[:800]}")

def test_chat_outdoor_suggestion():
    session = f"test_{uuid.uuid4().hex[:8]}"
    payload = {
        "message": "Cosa mi consigli ora?",
        "session_id": session,
        "user_context": {
            "total_points": 0,
            "total_study_seconds": 0,
            "current_session_seconds": 0,
            "is_studying": False,
            "blocked_apps": [],
            "screen_time_today_seconds": 14400,
            "last_study_session_minutes": 0,
        },
    }
    r = post_chat(payload)
    if r.status_code != 200:
        record("Chat (b) high screen time → outdoor", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    resp_text = body.get("response", "")
    hits = contains_any(resp_text, KEYWORDS_OUTDOOR)
    ok = bool(hits)
    record("Chat (b) high screen time → outdoor",
           ok,
           f"keywords_matched={hits}\nresponse_excerpt={resp_text[:800]}")

def test_chat_quiz():
    session = f"test_{uuid.uuid4().hex[:8]}"
    payload = {
        "message": "Proponimi un quiz di matematica per favore",
        "session_id": session,
        "user_context": {
            "total_points": 50,
            "total_study_seconds": 7200,
            "current_session_seconds": 600,
            "is_studying": True,
            "blocked_apps": [],
            "screen_time_today_seconds": 600,
            "last_study_session_minutes": 30,
        },
    }
    r = post_chat(payload)
    if r.status_code != 200:
        record("Chat (c) math quiz request", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    resp_text = body.get("response", "")
    has_question = "?" in resp_text or any(
        w in resp_text.lower() for w in ["quanto", "quale", "calcola", "risolvi", "trova", "quali", "qual è"]
    )
    record("Chat (c) math quiz request",
           has_question,
           f"has_question={has_question}\nresponse_excerpt={resp_text[:800]}")

def test_chat_with_images():
    session = f"test_{uuid.uuid4().hex[:8]}"
    img1 = make_small_png_base64((255, 0, 0))
    img2 = make_small_png_base64((0, 128, 255))
    payload = {
        "message": "Cosa vedi in queste immagini?",
        "session_id": session,
        "images_base64": [img1, img2],
        "user_context": {
            "total_points": 10,
            "total_study_seconds": 1200,
            "current_session_seconds": 0,
            "is_studying": False,
        },
    }
    r = post_chat(payload, timeout=180)
    if r.status_code != 200:
        record("Chat (d) 2 base64 images", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    resp_text = body.get("response", "")
    ok = len(resp_text.strip()) > 20
    record("Chat (d) 2 base64 images",
           ok,
           f"len={len(resp_text)}\nresponse_excerpt={resp_text[:800]}")

def test_chat_without_context():
    session = f"test_{uuid.uuid4().hex[:8]}"
    payload = {
        "message": "Ciao tutor, presentati in breve.",
        "session_id": session,
    }
    r = post_chat(payload)
    ok = r.status_code == 200 and isinstance(r.json().get("response"), str) and len(r.json().get("response", "").strip()) > 0
    record("Chat (e) no user_context",
           ok,
           f"status={r.status_code} response_excerpt={r.text[:600]}")

# ---------- /api/coach/proactive scenarios ----------
def post_coach(payload, timeout=90):
    return requests.post(f"{API}/coach/proactive", json=payload, timeout=timeout)

def test_coach_inactive():
    ctx = {
        "total_points": 0,
        "total_study_seconds": 0,
        "current_session_seconds": 0,
        "is_studying": False,
        "blocked_apps": [],
        "screen_time_today_seconds": 0,
        "last_study_session_minutes": 0,
    }
    r = post_coach(ctx)
    if r.status_code != 200:
        record("Coach (a) inactive student", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    sug = body.get("suggestion", "")
    ok = isinstance(sug, str) and len(sug.strip()) > 0
    record("Coach (a) inactive student", ok,
           f"suggestion={sug[:400]}")

def test_coach_long_study():
    ctx = {
        "total_points": 120,
        "total_study_seconds": 14400,
        "current_session_seconds": 4000,
        "is_studying": True,
        "blocked_apps": ["Instagram"],
        "screen_time_today_seconds": 2000,
        "last_study_session_minutes": 0,
    }
    r = post_coach(ctx)
    if r.status_code != 200:
        record("Coach (b) long study → break", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    sug = body.get("suggestion", "")
    hits = contains_any(sug, KEYWORDS_BREAK + ["aria"])
    ok = bool(hits)
    record("Coach (b) long study → break", ok,
           f"keywords={hits}\nsuggestion={sug[:400]}")

def test_coach_high_screen_time():
    ctx = {
        "total_points": 30,
        "total_study_seconds": 3600,
        "current_session_seconds": 0,
        "is_studying": False,
        "blocked_apps": [],
        "screen_time_today_seconds": 18000,
        "last_study_session_minutes": 0,
    }
    r = post_coach(ctx)
    if r.status_code != 200:
        record("Coach (c) high screen time → outdoor", False,
               f"status={r.status_code} body={r.text[:500]}")
        return
    body = r.json()
    sug = body.get("suggestion", "")
    hits = contains_any(sug, KEYWORDS_OUTDOOR)
    ok = bool(hits)
    record("Coach (c) high screen time → outdoor", ok,
           f"keywords={hits}\nsuggestion={sug[:400]}")


if __name__ == "__main__":
    print("=" * 70)
    print("StudyFocus Backend Test Suite")
    print("=" * 70)

    test_root()
    test_health()

    test_chat_break_suggestion()
    test_chat_outdoor_suggestion()
    test_chat_quiz()
    test_chat_with_images()
    test_chat_without_context()

    test_coach_inactive()
    test_coach_long_study()
    test_coach_high_screen_time()

    print("\n" + "=" * 70)
    print("SUMMARY")
    print("=" * 70)
    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    for name, ok, _ in results:
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}")
    print(f"\n{passed}/{total} tests passed")
