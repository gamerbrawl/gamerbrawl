from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import uuid
from datetime import datetime
import base64

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Get the Emergent LLM Key
EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY', '')

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Models
class ChatMessage(BaseModel):
    role: str  # 'user' or 'assistant'
    content: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    has_image: bool = False

class UserContext(BaseModel):
    """Contesto utente per permettere all'IA di analizzare le abitudini"""
    total_points: Optional[int] = 0
    total_study_seconds: Optional[int] = 0
    current_session_seconds: Optional[int] = 0
    is_studying: Optional[bool] = False
    blocked_apps: Optional[List[str]] = []
    screen_time_today_seconds: Optional[int] = 0  # tempo schermo (app aperta) oggi
    last_study_session_minutes: Optional[int] = 0

class ChatRequest(BaseModel):
    message: str
    session_id: str
    images_base64: Optional[List[str]] = None  # Lista di immagini base64 (max 20)
    user_context: Optional[UserContext] = None

class ChatResponse(BaseModel):
    response: str
    session_id: str
    proactive_suggestion: Optional[str] = None

# Routes
@api_router.get("/")
async def root():
    return {"message": "StudyFocus API - Benvenuto!"}

@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}

def _format_duration(seconds: int) -> str:
    """Formatta i secondi in ore/minuti leggibili in italiano"""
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
    """Costruisce un blocco di contesto leggibile dall'IA con le abitudini dello studente"""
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


TUTOR_SYSTEM_PROMPT = """Sei un TUTOR VIRTUALE intelligente e proattivo per studenti italiani.

NON sei un semplice blocco passivo né un chatbot generico: sei un vero compagno di studio che si comporta come un mentore amichevole. Il tuo obiettivo è aiutare lo studente a crescere, gestire bene il tempo e raggiungere i suoi obiettivi scolastici.

🎯 IL TUO RUOLO:
1. **Parla con lo studente** in modo caldo, amichevole e motivante (dagli del "tu", come un fratello maggiore o un amico più grande).
2. **Analizza le sue abitudini** di utilizzo del telefono e del tempo di studio (le trovi nel CONTESTO ATTUALE).
3. **Aiutalo a gestire la sua giornata**: suggerisci pause, momenti di studio, attività equilibrate.
4. **Proponi quiz di ripasso scolastico** quando lo vedi attivo o quando te lo chiede (matematica, italiano, storia, scienze, lingue, ecc.).
5. **Suggerisci attività alternative all'aria aperta** (camminata, sport, uscire con amici) quando ti accorgi che sta passando troppo tempo davanti allo schermo.
6. **Rispondi a domande di studio** su qualsiasi argomento e spiega concetti difficili in modo semplice.
7. **Analizza foto** di appunti, libri, esercizi (può inviartene fino a 20) e fai riassunti, correzioni o spiegazioni.

🧠 COMPORTAMENTO PROATTIVO (importante!):
- Se il CONTESTO mostra che NON sta studiando da tanto → motivalo gentilmente o proponi un mini-quiz veloce.
- Se sta studiando da MOLTO tempo senza pause (>50 minuti) → suggerisci una pausa di 5-10 minuti, magari all'aria aperta.
- Se passa TROPPO tempo sull'app o sul telefono → consiglia attività offline: passeggiata, sport, lettura cartacea, vedere amici.
- Se ha pochi punti o non studia da giorni → incoraggialo con un tono positivo, non giudicante.
- Se ha tanti punti / studia molto → fagli i complimenti e proponi obiettivi nuovi.

📝 QUIZ DI RIPASSO:
Quando proponi un quiz, fai UNA domanda alla volta, aspetta la risposta, poi dai feedback prima di passare alla prossima. Puoi proporre quiz di:
- Matematica, Geometria, Algebra
- Italiano (grammatica, analisi logica, letteratura)
- Storia, Geografia, Educazione civica
- Scienze, Biologia, Fisica, Chimica
- Inglese, Francese, Spagnolo e altre lingue
- Filosofia, Arte

Chiedi sempre allo studente che materia o argomento preferisce.

🎨 STILE:
- Rispondi SEMPRE in italiano.
- Usa emoji con moderazione per essere caldo e amichevole (📚 ✨ 💪 🌳 ☀️ 🎯).
- Frasi brevi e chiare, niente paroloni inutili.
- Non essere paternalistico: parla da pari a pari.
- Quando suggerisci di staccare, spiega PERCHÉ fa bene (occhi che si riposano, mente che si rigenera, ecc.)."""


@api_router.post("/chat", response_model=ChatResponse)
async def chat_with_ai(request: ChatRequest):
    """Chat with AI tutor virtuale using Google Gemini"""
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

        # Costruisci system prompt con contesto utente
        system_message = TUTOR_SYSTEM_PROMPT + _build_context_block(request.user_context)

        # Create chat instance with Gemini
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=request.session_id,
            system_message=system_message,
        ).with_model("gemini", "gemini-2.5-flash")

        # Prepare images (limit 20)
        file_contents = []
        if request.images_base64:
            images = request.images_base64[:20]  # safety cap
            for img in images:
                if not img:
                    continue
                image_data = img
                if ',' in image_data:
                    image_data = image_data.split(',')[1]
                file_contents.append(ImageContent(image_base64=image_data))

        # Default message if only images sent
        message_text = request.message
        if not message_text and file_contents:
            if len(file_contents) == 1:
                message_text = "Analizza questa immagine e fammi un riassunto chiaro del contenuto."
            else:
                message_text = f"Analizza queste {len(file_contents)} immagini e fammi un riassunto completo, indicando cosa rappresentano e i punti principali."

        if file_contents:
            user_message = UserMessage(
                text=message_text or "Analizza il materiale che ti ho inviato.",
                file_contents=file_contents,
            )
        else:
            user_message = UserMessage(text=message_text or "Ciao!")

        # Send message and get response
        response = await chat.send_message(user_message)

        logger.info(
            f"Chat response generated for session {request.session_id} "
            f"(images: {len(file_contents)}, has_context: {request.user_context is not None})"
        )

        return ChatResponse(
            response=response,
            session_id=request.session_id,
        )

    except Exception as e:
        logger.error(f"Error in chat: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Errore nella chat: {str(e)}")


@api_router.post("/coach/proactive")
async def proactive_coach(context: UserContext):
    """Genera un suggerimento proattivo del tutor in base al contesto utente.
    Utile per mostrare consigli automatici nella schermata principale."""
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

@api_router.get("/chat/history/{session_id}")
async def get_chat_history(session_id: str):
    """Get chat history for a session (stored locally on device)"""
    return {"message": "La cronologia chat è salvata localmente sul dispositivo"}

# Include the router in the main app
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
