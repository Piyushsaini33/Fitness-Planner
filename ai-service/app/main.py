import hmac
import logging

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .config import AI_SERVICE_SECRET, WEAK_EVIDENCE_THRESHOLD
from .rag import (
    generate_grounded_answer,
    cited_chunk_indices,
    is_quota_error,
    is_model_refusal,
    is_weak_evidence,
    retrieve_chunks,
    source_payload,
)
from .safety import is_sensitive_question

app = FastAPI(title="FitMind AI Service")
logger = logging.getLogger("ai-service.ask")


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
            top_score = max((float(chunk.get("score", 0)) for chunk in chunks), default=0.0)
            logger.info(
                "ask refusal path=low_score top_score=%.4f threshold=%.2f",
                top_score,
                WEAK_EVIDENCE_THRESHOLD,
            )
            return {
                "answer": "The available sources do not provide enough information to answer that question.",
                "sources": [],
            }
        answer = generate_grounded_answer(question, chunks)
        if is_model_refusal(answer):
            logger.info("ask refusal path=model_refused")
            return {"answer": answer, "sources": []}

        cited_indices = cited_chunk_indices(answer, len(chunks))
        if cited_indices is None:
            logger.info("ask refusal path=bad_citation")
            answer = "The available sources do not provide enough information to answer that question."
            return {"answer": answer, "sources": []}

        cited_chunks = [chunks[index - 1] for index in cited_indices]
        return {"answer": answer, "sources": source_payload(cited_chunks)}
    except Exception as error:
        if is_quota_error(error):
            raise HTTPException(
                status_code=429,
                detail="The AI service quota is temporarily exhausted. Please try again later.",
            ) from error
        raise HTTPException(status_code=502, detail="The AI service could not complete the request") from error
