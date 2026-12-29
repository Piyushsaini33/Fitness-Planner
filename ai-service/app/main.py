import hmac

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .config import AI_SERVICE_SECRET, WEAK_EVIDENCE_THRESHOLD
from .rag import (
    generate_grounded_answer,
    is_quota_error,
    is_weak_evidence,
    references_are_grounded,
    retrieve_chunks,
    source_payload,
)
from .safety import is_sensitive_question

app = FastAPI(title="FitMind AI Service")


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/ask")
def ask(payload: AskRequest, x_service_secret: str | None = Header(default=None, alias="X-Service-Secret")):
    if not AI_SERVICE_SECRET:
        raise HTTPException(status_code=503, detail="AI service authentication is not configured")
    if not x_service_secret or not hmac.compare_digest(x_service_secret, AI_SERVICE_SECRET):
        raise HTTPException(status_code=401, detail="Invalid service secret")

    question = payload.question.strip()
    if is_sensitive_question(question):
        raise HTTPException(
            status_code=400,
            detail="This service cannot advise on medical conditions, injuries, or eating disorders. Please consult a qualified professional.",
        )
    if len(question) < 3:
        raise HTTPException(status_code=422, detail="Question must contain at least 3 characters")

    try:
        chunks = retrieve_chunks(question)
        if is_weak_evidence(chunks, WEAK_EVIDENCE_THRESHOLD):
            return {
                "answer": "The available sources do not provide enough information to answer that question.",
                "sources": [],
            }
        answer = generate_grounded_answer(question, chunks)
        if not references_are_grounded(answer, len(chunks)):
            answer = "The available sources do not provide enough information to answer that question."
            chunks = []
        return {"answer": answer, "sources": source_payload(chunks)}
    except Exception as error:
        if is_quota_error(error):
            raise HTTPException(
                status_code=429,
                detail="The AI service quota is temporarily exhausted. Please try again later.",
            ) from error
        raise HTTPException(status_code=502, detail="The AI service could not complete the request") from error
