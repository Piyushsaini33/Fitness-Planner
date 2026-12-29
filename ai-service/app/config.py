import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = Path(os.getenv("PDF_DATA_DIR", BASE_DIR / "data"))
MONGO_URI = os.getenv("MONGO_URI", "")
RAG_DB_NAME = os.getenv("RAG_DB_NAME", "fitmind")
RAG_COLLECTION = os.getenv("RAG_COLLECTION", "rag_chunks")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
LLM_MODEL = os.getenv("LLM_MODEL", "")
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "")
EMBEDDING_DIM = int(os.getenv("EMBEDDING_DIM", "768"))
AI_SERVICE_SECRET = os.getenv("AI_SERVICE_SECRET", "")
VECTOR_INDEX = os.getenv("VECTOR_INDEX", "vector_index")
WEAK_EVIDENCE_THRESHOLD = float(os.getenv("WEAK_EVIDENCE_THRESHOLD", "0.84"))
