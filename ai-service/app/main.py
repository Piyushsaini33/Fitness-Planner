import logging
import hmac
import re
from time import perf_counter

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .config import AI_SERVICE_SECRET, GEMINI_API_KEY, WEAK_EVIDENCE_THRESHOLD
from .coaching import CoachRequest, calculate_metrics, generate_coach_output
from .planning import PlanGenerationError, PlanRequest, generate_plan
from .rag import (
    generate_grounded_answer,
    cited_source_indices,
    group_chunks_by_source,
    is_quota_error,
    is_model_refusal,
    is_weak_evidence,
    retrieve_chunks,
    source_payload,
)
from .safety import is_sensitive_question

app = FastAPI(title="FitMind AI Service")
logger = logging.getLogger("ai-service.ask")
COACH_REFUSAL = "There is too little progress data to explain yet. Add planned workout days and at least two dated measurements for a trend."


def public_coach_metrics(metrics):
    return {
        "completionRatePercent": metrics.completion_rate_percent,
        "completedDays": metrics.completed_days,
        "plannedDays": metrics.planned_days,
        "weightChangeKg": metrics.weight_change_kg,
        "weightMeasurements": metrics.weight_measurements,
        "waistChangeCm": metrics.waist_change_cm,
        "waistMeasurements": metrics.waist_measurements
    }


def coach_data_limit_text(metrics):
    messages = []
    if metrics.completion_rate_percent is None:
        messages.append("There is too little workout history to estimate a completion rate.")
    elif metrics.planned_days < 3:
        messages.append("Workout completion history is limited to fewer than three planned days.")
    if metrics.weight_measurements < 2:
        messages.append("There is too little weight history to show a trend.")
    if metrics.waist_measurements < 2:
        messages.append("There is too little waist history to show a trend.")
    return " ".join(messages)


def _safe_error_text(error: Exception, payload) -> str:
    message = str(error)
    protected = [AI_SERVICE_SECRET, GEMINI_API_KEY]

    def collect(value):
        if isinstance(value, dict):
            for nested in value.values():
                collect(nested)
        elif isinstance(value, (list, tuple)):
            for nested in value:
                collect(nested)
        elif value is not None:
            protected.append(str(value))
            if isinstance(value, float) and value.is_integer():
                protected.append(str(int(value)))

    collect(payload.model_dump(mode="json"))
    for value in sorted((item for item in protected if item), key=len, reverse=True):
        message = message.replace(value, "[redacted]")
    message = re.sub(r"AIza[0-9A-Za-z_-]{20,}", "[redacted]", message)
    message = re.sub(r"(?i)(bearer\s+)[^\s,;]+", r"\1[redacted]", message)
    return message[:1000]


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)


@app.get("/health")
def health():
    return {"status": "ok"}


def require_service_secret(x_service_secret: str | None = Header(default=None, alias="X-Service-Secret")):
    if not AI_SERVICE_SECRET:
        raise HTTPException(status_code=503, detail="AI service authentication is not configured")
    if not x_service_secret or not hmac.compare_digest(x_service_secret, AI_SERVICE_SECRET):
        raise HTTPException(status_code=401, detail="Invalid service secret")
    return True


@app.post("/ask")
def ask(payload: AskRequest, _authorized: bool = Depends(require_service_secret)):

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
        sources = group_chunks_by_source(chunks)
        answer = generate_grounded_answer(question, sources)
        if is_model_refusal(answer):
            logger.info("ask refusal path=model_refused")
            return {"answer": answer, "sources": []}

        cited_indices = cited_source_indices(answer, len(sources))
        if cited_indices is None:
            logger.info("ask refusal path=bad_citation")
            answer = "The available sources do not provide enough information to answer that question."
            return {"answer": answer, "sources": []}

        cited_sources = [sources[index - 1] for index in cited_indices]
        return {"answer": answer, "sources": source_payload(cited_sources)}
    except Exception as error:
        if is_quota_error(error):
            raise HTTPException(
                status_code=429,
                detail="The AI service quota is temporarily exhausted. Please try again later.",
            ) from error
        raise HTTPException(status_code=502, detail="The AI service could not complete the request") from error


@app.post("/plan")
def plan(payload: PlanRequest, _authorized: bool = Depends(require_service_secret)):
    query = (
        f"Fitness guidelines for age {payload.age}, goal {payload.goal}, diet {payload.diet}, "
        f"activity level {payload.activity}, declared injury {payload.injury}, available time {payload.time} minutes."
    )
    try:
        retrieval_started = perf_counter()
        try:
            chunks = retrieve_chunks(query)
        except Exception as error:
            logger.info(
                "plan retrieval elapsed_ms=%.0f outcome=error type=%s",
                (perf_counter() - retrieval_started) * 1000,
                type(error).__name__,
            )
            raise
        logger.info(
            "plan retrieval elapsed_ms=%.0f outcome=success",
            (perf_counter() - retrieval_started) * 1000,
        )
        top_score = max((float(chunk.get("score", 0)) for chunk in chunks), default=0.0)
        logger.info("plan retrieval top_score=%.4f threshold=%.2f", top_score, WEAK_EVIDENCE_THRESHOLD)
        if is_weak_evidence(chunks, WEAK_EVIDENCE_THRESHOLD):
            raise HTTPException(status_code=503, detail="There is not enough guideline evidence to generate a safe plan.")
        sources = group_chunks_by_source(chunks)
        output = generate_plan(payload, sources)
        return output.model_dump()
    except HTTPException:
        raise
    except Exception as error:
        if is_quota_error(error):
            raise HTTPException(status_code=429, detail="The AI service quota is temporarily exhausted. Please try again later.") from error
        if isinstance(error, PlanGenerationError):
            cause = error.__cause__ or error
            logger.error("plan generation failed type=%s message=%s", type(cause).__name__, _safe_error_text(cause, payload))
            raise HTTPException(status_code=502, detail="Unable to generate a safe plan after one retry.") from error
        logger.error("plan generation failed type=%s message=%s", type(error).__name__, _safe_error_text(error, payload))
        raise HTTPException(status_code=502, detail="Unable to generate a safe plan.") from error


@app.post("/coach")
def coach(payload: CoachRequest, _authorized: bool = Depends(require_service_secret)):
    metrics = calculate_metrics(payload)
    if metrics.completion_rate_percent is None and metrics.weight_change_kg is None and metrics.waist_change_cm is None:
        return {"metrics": public_coach_metrics(metrics), "explanation": COACH_REFUSAL, "suggestions": [], "sources": []}

    query = "Fitness guideline suggestions for interpreting workout completion, weight progress, waist measurements, and consistent activity habits."
    try:
        chunks = retrieve_chunks(query)
        top_score = max((float(chunk.get("score", 0)) for chunk in chunks), default=0.0)
        logger.info("coach retrieval top_score=%.4f threshold=%.2f", top_score, WEAK_EVIDENCE_THRESHOLD)
        if is_weak_evidence(chunks, WEAK_EVIDENCE_THRESHOLD):
            logger.info("coach refusal path=low_score")
            return {
                "metrics": public_coach_metrics(metrics),
                "explanation": "The metrics were calculated, but retrieved guidelines were too weak to support suggestions.",
                "suggestions": [],
                "sources": [],
            }
        sources = group_chunks_by_source(chunks)
        output = generate_coach_output(payload, metrics, sources)
        data_limit_text = coach_data_limit_text(metrics)
        explanation = f"{data_limit_text} {output.explanation}".strip()
        cited_indices = sorted({suggestion.source_index for suggestion in output.suggestions})
        cited_sources = [sources[index - 1] for index in cited_indices]
        source_by_index = {index: sources[index - 1] for index in cited_indices}
        suggestions = [
            {"text": suggestion.text, "source": source_payload([source_by_index[suggestion.source_index]])[0]}
            for suggestion in output.suggestions
        ]
        return {
            "metrics": public_coach_metrics(metrics),
            "explanation": explanation,
            "suggestions": suggestions,
            "sources": source_payload(cited_sources),
        }
    except Exception as error:
        if is_quota_error(error):
            raise HTTPException(status_code=429, detail="The AI service quota is temporarily exhausted. Please try again later.") from error
        logger.error("coach explanation failed type=%s message=%s", type(error).__name__, _safe_error_text(error, payload))
        raise HTTPException(status_code=502, detail="Unable to generate a safe coaching explanation.") from error
