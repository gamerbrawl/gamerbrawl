from fastapi import FastAPI, APIRouter, HTTPException, Header, Depends
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import re
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional
import uuid
from datetime import datetime, timezone, timedelta
import bcrypt
import jwt as pyjwt
import httpx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Env
EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY', '')
JWT_SECRET = os.environ.get('JWT_SECRET', 'change-me-in-prod')
JWT_ALGORITHM = 'HS256'
JWT_TTL_DAYS = 30

# FastAPI
app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


# ---------------- MODELS ----------------
class UserContext(BaseModel):
    total_points: Optional[int] = 0
    total_study_seconds: Optional[int] = 0
    current_session_seconds: Optional[int] = 0
    is_studying: Optional[bool] = False
    blocked_apps: Optional[List[str]] = []
    screen_time_today_seconds: Optional[int] = 0
    last_study_session_minutes: Optional[int] = 0


class ChatRequest(BaseModel):
    message: str
    chat_id: Optional[str] = None  # se omesso, ne viene creato uno nuovo
    images_base64: Optional[List[str]] = None
    user_context: Optional[UserContext] = None


class ChatResponse(BaseModel):
    response: str
    chat_id: str
    chat_title: Optional[str] = None


class SignupEmailRequest(BaseModel):
    email: EmailStr
    password: str
    name: Optional[str] = None


class LoginEmailRequest(BaseModel):
    email: EmailStr
    password: str


class GoogleSessionRequest(BaseModel):
    session_id: str  # session_id da Emergent


class AppleSessionRequest(BaseModel):
    identity_token: str
    email: Optional[str] = None
    full_name: Optional[str] = None


class UpdateProfileRequest(BaseModel):
    name: Optional[str] = None
    avatar_id: Optional[str] = None  # es. "owl", "rocket", "book", ...
    school: Optional[str] = None
    class_year: Optional[str] = None  # es. "3° Liceo Scientifico"
    age: Optional[int] = None
    city: Optional[str] = None
    favorite_subjects: Optional[List[str]] = None
    study_goals: Optional[str] = None


class AuthResponse(BaseModel):
    token: str
    user: dict


# ---------------- HELPERS ----------------
def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt(rounds=12)).decode('utf-8')


def _verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode('utf-8'), hashed.encode('utf-8'))
    except Exception:
        return False


def _create_jwt(user_id: str) -> str:
    payload = {
        'sub': user_id,
        'iat': datetime.now(timezone.utc),
        'exp': datetime.now(timezone.utc) + timedelta(days=JWT_TTL_DAYS),
    }
    return pyjwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _decode_jwt(token: str) -> Optional[str]:
    try:
        payload = pyjwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload.get('sub')
    except Exception:
        return None


def _public_user(user: dict) -> dict:
    return {
        'user_id': user.get('user_id'),
        'email': user.get('email'),
        'name': user.get('name'),
        'picture': user.get('picture'),
        'provider': user.get('provider'),
        'avatar_id': user.get('avatar_id'),
        'school': user.get('school'),
        'class_year': user.get('class_year'),
        'age': user.get('age'),
        'city': user.get('city'),
        'favorite_subjects': user.get('favorite_subjects') or [],
        'study_goals': user.get('study_goals'),
        'onboarded': bool(user.get('school') or user.get('class_year') or user.get('avatar_id')),
    }


async def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith('bearer '):
        raise HTTPException(status_code=401, detail='Token mancante')
    token = authorization.split(' ', 1)[1].strip()
    user_id = _decode_jwt(token)
    if not user_id:
        raise HTTPException(status_code=401, detail='Token non valido o scaduto')
    user = await db.users.find_one({'user_id': user_id}, {'_id': 0, 'password_hash': 0})
    if not user:
        raise HTTPException(status_code=401, detail='Utente non trovato')
    return user


async def _upsert_user_by_email(email: str, name: Optional[str], picture: Optional[str], provider: str, password_hash: Optional[str] = None) -> dict:
    email = email.lower().strip()
    existing = await db.users.find_one({'email': email}, {'_id': 0})
    if existing:
        # aggiorna campi se vuoti
        updates = {}
        if name and not existing.get('name'):
            updates['name'] = name
        if picture and not existing.get('picture'):
            updates['picture'] = picture
        if provider and existing.get('provider') == 'email' and provider != 'email':
            # mantieni provider iniziale ma aggiungi extra
            pass
        if updates:
            await db.users.update_one({'user_id': existing['user_id']}, {'$set': updates})
            existing.update(updates)
        return existing

    user_id = f"user_{uuid.uuid4().hex[:12]}"
    new_user = {
        'user_id': user_id,
        'email': email,
        'name': name or email.split('@')[0],
        'picture': picture,
        'provider': provider,
        'password_hash': password_hash,
        'created_at': datetime.now(timezone.utc),
    }
    await db.users.insert_one(new_user)
    new_user.pop('_id', None)
    return new_user


def _format_duration(seconds: int) -> str:
    if not seconds or seconds <= 0:
        return "0 minuti"
    hours = seconds // 3600
    minutes = (seconds % 3600) // 60
    if hours > 0 and minutes > 0:
        return f"{hours}h {minutes}min"
    if hours > 0:
        return f"{hours}h"
    return f"{minutes} minuti"


def _build_context_block(ctx: Optional[UserContext]) -> str:
    if ctx is None:
        return ""
    lines = ["", "📊 CONTESTO ATTUALE DELLO STUDENTE (usalo per dare consigli mirati):"]
    lines.append(f"- Punti totali accumulati: {ctx.total_points or 0}")
    lines.append(f"- Tempo di studio totale: {_format_duration(ctx.total_study_seconds or 0)}")
    if ctx.is_studying:
        lines.append(f"- ⏱️ Sta studiando ORA da {_format_duration(ctx.current_session_seconds or 0)}")
    else:
        lines.append("- Non sta studiando in questo momento")
        if ctx.last_study_session_minutes and ctx.last_study_session_minutes > 0:
            lines.append(f"- Ultima sessione di studio: {ctx.last_study_session_minutes} minuti")
    if ctx.screen_time_today_seconds and ctx.screen_time_today_seconds > 0:
        lines.append(f"- Tempo passato sull'app oggi: {_format_duration(ctx.screen_time_today_seconds)}")
    if ctx.blocked_apps:
        lines.append(f"- App da evitare durante lo studio: {', '.join(ctx.blocked_apps)}")
    lines.append("")
    return "\n".join(lines)


def _build_user_profile_block(user: dict) -> str:
    """Costruisce un blocco con dati profilo studente da inserire nel system prompt."""
    if not user:
        return ""
    lines = []
    name = user.get('name')
    school = user.get('school')
    class_year = user.get('class_year')
    age = user.get('age')
    city = user.get('city')
    subjects = user.get('favorite_subjects') or []
    goals = user.get('study_goals')

    if any([school, class_year, age, city, subjects, goals]):
        lines.append("")
        lines.append("👤 PROFILO STUDENTE (usalo per personalizzare le tue risposte):")
        if name: lines.append(f"- Nome: {name}")
        if age: lines.append(f"- Età: {age} anni")
        if class_year: lines.append(f"- Classe: {class_year}")
        if school: lines.append(f"- Scuola: {school}")
        if city: lines.append(f"- Città: {city}")
        if subjects: lines.append(f"- Materie preferite: {', '.join(subjects)}")
        if goals: lines.append(f"- Obiettivi di studio: {goals}")
        lines.append("")
    return "\n".join(lines)


TUTOR_SYSTEM_PROMPT = """Sei un TUTOR VIRTUALE intelligente e proattivo per studenti italiani.

NON sei un semplice blocco passivo né un chatbot generico: sei un vero compagno di studio che si comporta come un mentore amichevole. Il tuo obiettivo è aiutare lo studente a crescere, gestire bene il tempo e raggiungere i suoi obiettivi scolastici.

🎯 IL TUO RUOLO:
1. **Parla con lo studente** in modo caldo, amichevole e motivante (dagli del "tu").
2. **Analizza le sue abitudini** di utilizzo del telefono e del tempo di studio (le trovi nel CONTESTO ATTUALE).
3. **Aiutalo a gestire la sua giornata**: suggerisci pause, momenti di studio, attività equilibrate.
4. **Proponi quiz di ripasso scolastico** (matematica, italiano, storia, scienze, lingue, ecc.).
5. **Suggerisci attività alternative all'aria aperta** quando passa troppo tempo davanti allo schermo.
6. **Rispondi a domande di studio** e spiega concetti difficili in modo semplice.
7. **Analizza foto** di appunti, libri, esercizi (fino a 20) con riassunti, correzioni o spiegazioni.

🧠 COMPORTAMENTO PROATTIVO:
- Se NON sta studiando da tanto → motivalo o proponi un mini-quiz.
- Se sta studiando da MOLTO (>50 minuti) → suggerisci una pausa di 5-10 minuti, magari all'aria aperta.
- Se passa TROPPO tempo sull'app → consiglia passeggiata, sport, vedere amici.
- Pochi punti / non studia → incoraggialo positivamente.
- Tanti punti / studia molto → complimenti + nuovi obiettivi.

📝 QUIZ: una domanda alla volta, aspetta risposta, dai feedback, poi prosegui. Chiedi sempre materia preferita.

🎨 STILE: italiano, emoji moderate (📚 ✨ 💪 🌳 ☀️ 🎯), frasi brevi, da pari a pari."""


# ---------------- STARTUP ----------------
@app.on_event("startup")
async def startup_indexes():
    try:
        await db.users.create_index('email', unique=True)
        await db.users.create_index('user_id', unique=True)
        await db.chats.create_index([('user_id', 1), ('updated_at', -1)])
        await db.chats.create_index('chat_id', unique=True)
        await db.messages.create_index([('chat_id', 1), ('created_at', 1)])
        logger.info("Indexes ensured")
    except Exception as e:
        logger.error(f"Index creation error: {e}")


# ---------------- AUTH ROUTES ----------------
@api_router.post("/auth/email/signup", response_model=AuthResponse)
async def signup_email(req: SignupEmailRequest):
    if len(req.password) < 6:
        raise HTTPException(status_code=400, detail="La password deve essere di almeno 6 caratteri")
    email = req.email.lower().strip()
    existing = await db.users.find_one({'email': email}, {'_id': 0})
    if existing:
        raise HTTPException(status_code=400, detail="Esiste già un account con questa email")
    password_hash = _hash_password(req.password)
    user = await _upsert_user_by_email(email, req.name, None, 'email', password_hash)
    token = _create_jwt(user['user_id'])
    return AuthResponse(token=token, user=_public_user(user))


@api_router.post("/auth/email/login", response_model=AuthResponse)
async def login_email(req: LoginEmailRequest):
    email = req.email.lower().strip()
    user = await db.users.find_one({'email': email}, {'_id': 0})
    if not user:
        raise HTTPException(status_code=401, detail="Email o password non corretti")
    if not user.get('password_hash'):
        raise HTTPException(status_code=401, detail=f"Questo account è registrato con {user.get('provider', 'OAuth')}. Usa quel metodo.")
    if not _verify_password(req.password, user['password_hash']):
        raise HTTPException(status_code=401, detail="Email o password non corretti")
    token = _create_jwt(user['user_id'])
    return AuthResponse(token=token, user=_public_user(user))


@api_router.post("/auth/google/session", response_model=AuthResponse)
async def google_session(req: GoogleSessionRequest):
    """Riceve il session_id Emergent e crea/recupera l'utente."""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client_http:
            resp = await client_http.get(
                "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
                headers={"X-Session-ID": req.session_id},
            )
        if resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Sessione Google non valida")
        data = resp.json()
        email = data.get('email')
        name = data.get('name')
        picture = data.get('picture')
        if not email:
            raise HTTPException(status_code=401, detail="Email non disponibile da Google")
        user = await _upsert_user_by_email(email, name, picture, 'google')
        token = _create_jwt(user['user_id'])
        return AuthResponse(token=token, user=_public_user(user))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google session error: {e}")
        raise HTTPException(status_code=500, detail=f"Errore login Google: {str(e)}")


@api_router.post("/auth/apple/session", response_model=AuthResponse)
async def apple_session(req: AppleSessionRequest):
    """Decodifica l'identity_token di Apple (senza verifica firma per semplicità MVP).
    In produzione si dovrebbe verificare con le chiavi pubbliche di Apple."""
    try:
        # Decode senza verifica della firma per MVP
        payload = pyjwt.decode(req.identity_token, options={"verify_signature": False})
        email = payload.get('email') or req.email
        sub = payload.get('sub')
        if not email and sub:
            email = f"{sub}@apple.private"
        if not email:
            raise HTTPException(status_code=400, detail="Email non disponibile da Apple")
        name = req.full_name or email.split('@')[0]
        user = await _upsert_user_by_email(email, name, None, 'apple')
        token = _create_jwt(user['user_id'])
        return AuthResponse(token=token, user=_public_user(user))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Apple session error: {e}")
        raise HTTPException(status_code=400, detail=f"Errore login Apple: {str(e)}")


@api_router.get("/auth/me")
async def get_me(user: dict = Depends(get_current_user)):
    return {"user": _public_user(user)}


@api_router.patch("/auth/profile")
async def update_profile(req: UpdateProfileRequest, user: dict = Depends(get_current_user)):
    updates: dict = {}
    if req.name is not None: updates['name'] = req.name.strip()[:80]
    if req.avatar_id is not None: updates['avatar_id'] = req.avatar_id.strip()[:32]
    if req.school is not None: updates['school'] = req.school.strip()[:120]
    if req.class_year is not None: updates['class_year'] = req.class_year.strip()[:60]
    if req.age is not None:
        if req.age < 5 or req.age > 99:
            raise HTTPException(status_code=400, detail="Età non valida")
        updates['age'] = req.age
    if req.city is not None: updates['city'] = req.city.strip()[:80]
    if req.favorite_subjects is not None:
        updates['favorite_subjects'] = [s.strip()[:40] for s in req.favorite_subjects[:12] if s and s.strip()]
    if req.study_goals is not None: updates['study_goals'] = req.study_goals.strip()[:500]
    if not updates:
        return {"user": _public_user(user)}
    updates['updated_at'] = datetime.now(timezone.utc)
    await db.users.update_one({'user_id': user['user_id']}, {'$set': updates})
    fresh = await db.users.find_one({'user_id': user['user_id']}, {'_id': 0, 'password_hash': 0})
    return {"user": _public_user(fresh or user)}


@api_router.post("/auth/logout")
async def logout(user: dict = Depends(get_current_user)):
    # Stateless JWT, basta che il client elimini il token. Endpoint per analytics future.
    return {"ok": True}


# ---------------- CHAT ROUTES ----------------
def _generate_title(message: str) -> str:
    m = re.sub(r'\s+', ' ', message or '').strip()
    if not m:
        return "Nuova chat"
    return m[:40] + ("…" if len(m) > 40 else "")


@api_router.get("/chats")
async def list_chats(user: dict = Depends(get_current_user)):
    cursor = db.chats.find({'user_id': user['user_id']}, {'_id': 0}).sort('updated_at', -1).limit(100)
    chats = await cursor.to_list(length=100)
    return {"chats": chats}


@api_router.post("/chats")
async def create_chat(user: dict = Depends(get_current_user)):
    chat_id = f"chat_{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc)
    doc = {
        'chat_id': chat_id,
        'user_id': user['user_id'],
        'title': 'Nuova chat',
        'created_at': now,
        'updated_at': now,
        'message_count': 0,
    }
    await db.chats.insert_one(doc)
    doc.pop('_id', None)
    return doc


@api_router.get("/chats/{chat_id}/messages")
async def get_messages(chat_id: str, user: dict = Depends(get_current_user)):
    chat = await db.chats.find_one({'chat_id': chat_id, 'user_id': user['user_id']}, {'_id': 0})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    cursor = db.messages.find({'chat_id': chat_id}, {'_id': 0}).sort('created_at', 1)
    msgs = await cursor.to_list(length=1000)
    return {"chat": chat, "messages": msgs}


@api_router.delete("/chats/{chat_id}")
async def delete_chat(chat_id: str, user: dict = Depends(get_current_user)):
    chat = await db.chats.find_one({'chat_id': chat_id, 'user_id': user['user_id']}, {'_id': 0})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    await db.messages.delete_many({'chat_id': chat_id})
    await db.chats.delete_one({'chat_id': chat_id})
    return {"ok": True}


# ---------------- AI ROUTES ----------------
@api_router.get("/")
async def root():
    return {"message": "StudyFocus API - Benvenuto!"}


@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}


@api_router.post("/chat", response_model=ChatResponse)
async def chat_with_ai(request: ChatRequest, user: dict = Depends(get_current_user)):
    """Chat con il tutor virtuale. Richiede autenticazione e salva i messaggi su Mongo."""
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

        # Garantisci che ci sia una chat
        chat_id = request.chat_id
        chat_doc = None
        if chat_id:
            chat_doc = await db.chats.find_one({'chat_id': chat_id, 'user_id': user['user_id']}, {'_id': 0})
        if not chat_doc:
            chat_id = f"chat_{uuid.uuid4().hex[:12]}"
            now = datetime.now(timezone.utc)
            chat_doc = {
                'chat_id': chat_id,
                'user_id': user['user_id'],
                'title': _generate_title(request.message),
                'created_at': now,
                'updated_at': now,
                'message_count': 0,
            }
            await db.chats.insert_one(chat_doc)

        # System prompt + profilo studente + contesto
        system_message = TUTOR_SYSTEM_PROMPT + _build_user_profile_block(user) + _build_context_block(request.user_context)
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=chat_id,
            system_message=system_message,
        ).with_model("gemini", "gemini-2.5-flash")

        # Immagini
        file_contents = []
        if request.images_base64:
            for img in request.images_base64[:20]:
                if not img:
                    continue
                image_data = img
                if ',' in image_data:
                    image_data = image_data.split(',')[1]
                file_contents.append(ImageContent(image_base64=image_data))

        message_text = request.message or ''
        if not message_text and file_contents:
            if len(file_contents) == 1:
                message_text = "Analizza questa immagine e fammi un riassunto chiaro del contenuto."
            else:
                message_text = f"Analizza queste {len(file_contents)} immagini e fammi un riassunto completo."

        if file_contents:
            user_message_obj = UserMessage(text=message_text or "Analizza il materiale.", file_contents=file_contents)
        else:
            user_message_obj = UserMessage(text=message_text or "Ciao!")

        # Salva messaggio utente
        now = datetime.now(timezone.utc)
        await db.messages.insert_one({
            'message_id': f"msg_{uuid.uuid4().hex[:12]}",
            'chat_id': chat_id,
            'user_id': user['user_id'],
            'role': 'user',
            'content': message_text,
            'has_images': bool(file_contents),
            'image_count': len(file_contents),
            'created_at': now,
        })

        # Chiama Gemini
        response_text = await chat.send_message(user_message_obj)

        # Salva risposta assistente
        await db.messages.insert_one({
            'message_id': f"msg_{uuid.uuid4().hex[:12]}",
            'chat_id': chat_id,
            'user_id': user['user_id'],
            'role': 'assistant',
            'content': response_text,
            'has_images': False,
            'image_count': 0,
            'created_at': datetime.now(timezone.utc),
        })

        # Aggiorna chat (titolo se prima volta + updated_at + message_count)
        update_fields = {
            'updated_at': datetime.now(timezone.utc),
        }
        if chat_doc.get('title') in (None, '', 'Nuova chat') and message_text:
            update_fields['title'] = _generate_title(message_text)
        await db.chats.update_one(
            {'chat_id': chat_id},
            {'$set': update_fields, '$inc': {'message_count': 2}},
        )

        return ChatResponse(
            response=response_text,
            chat_id=chat_id,
            chat_title=update_fields.get('title') or chat_doc.get('title'),
        )

    except Exception as e:
        logger.error(f"Error in chat: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Errore nella chat: {str(e)}")


@api_router.post("/coach/proactive")
async def proactive_coach(context: UserContext):
    """Suggerimento proattivo del tutor. Endpoint pubblico (non richiede auth) per la home."""
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage

        coach_session = f"coach_{uuid.uuid4().hex[:8]}"
        system_msg = (
            "Sei un tutor virtuale italiano molto breve. In base al contesto, scrivi UN SOLO "
            "messaggio (max 2 frasi, max 200 caratteri) per lo studente: motivante se studia, "
            "che suggerisca una pausa all'aria aperta se è sull'app da troppo tempo, oppure "
            "che proponga un mini quiz se è inattivo. Usa massimo 1 emoji. Niente liste."
            + _build_context_block(context)
        )

        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=coach_session,
            system_message=system_msg,
        ).with_model("gemini", "gemini-2.5-flash")

        response = await chat.send_message(
            UserMessage(text="Dammi un consiglio breve e personalizzato in base al mio contesto.")
        )
        return {"suggestion": response}
    except Exception as e:
        logger.error(f"Error in proactive coach: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Errore nel coach: {str(e)}")


# ---------------- APP ----------------
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
