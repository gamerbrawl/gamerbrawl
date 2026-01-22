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

class ChatRequest(BaseModel):
    message: str
    session_id: str
    image_base64: Optional[str] = None  # Base64 encoded image

class ChatResponse(BaseModel):
    response: str
    session_id: str

# Routes
@api_router.get("/")
async def root():
    return {"message": "StudyFocus API - Benvenuto!"}

@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}

@api_router.post("/chat", response_model=ChatResponse)
async def chat_with_ai(request: ChatRequest):
    """Chat with AI assistant using Google Gemini"""
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
        
        # Create chat instance with Gemini
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=request.session_id,
            system_message="""Sei un assistente di studio intelligente e amichevole. 
Aiuti gli studenti a:
- Rispondere a domande su qualsiasi argomento
- Fare riassunti di testi e immagini
- Spiegare concetti difficili in modo semplice
- Creare quiz e domande di ripasso
- Motivare lo studente a continuare a studiare

Rispondi sempre in italiano in modo chiaro e utile."""
        ).with_model("gemini", "gemini-2.5-flash")
        
        # Prepare message with or without image
        if request.image_base64:
            # Clean base64 string (remove data URL prefix if present)
            image_data = request.image_base64
            if ',' in image_data:
                image_data = image_data.split(',')[1]
            
            image_content = ImageContent(image_base64=image_data)
            user_message = UserMessage(
                text=request.message or "Analizza questa immagine e fammi un riassunto del contenuto.",
                image_contents=[image_content]
            )
        else:
            user_message = UserMessage(text=request.message)
        
        # Send message and get response
        response = await chat.send_message(user_message)
        
        logger.info(f"Chat response generated for session {request.session_id}")
        
        return ChatResponse(
            response=response,
            session_id=request.session_id
        )
        
    except Exception as e:
        logger.error(f"Error in chat: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Errore nella chat: {str(e)}")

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
