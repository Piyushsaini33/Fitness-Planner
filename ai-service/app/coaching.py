"""Python-computed progress metrics and sourced coaching explanations."""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, ConfigDict, Field
from langchain_google_genai import ChatGoogleGenerativeAI

from .config import GEMINI_API_KEY, LLM_MODEL
from .rag import is_quota_error


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CompletionEntry(StrictModel):
    day: str = Field(min_length=1, max_length=40)
    status: str = Field(pattern="^(pending|done|skipped|rest)$")


class ProgressEntry(StrictModel):
    date: date
    weight: float | None = Field(default=None, gt=0, le=350)
    waist: float | None = Field(default=None, gt=0, le=500)


class CoachRequest(StrictModel):
    completion: list[CompletionEntry] = Field(default_factory=list, max_length=1000)
    progress: list[ProgressEntry] = Field(default_factory=list, max_length=500)


class CoachMetrics(StrictModel):
    completion_rate_percent: float | None
    completed_days: int
    planned_days: int
    weight_change_kg: float | None
    weight_measurements: int
    waist_change_cm: float | None
    waist_measurements: int
    data_notes: list[str]


class SourcedSuggestion(StrictModel):
    text: str = Field(min_length=1, max_length=500)
    source_index: int = Field(ge=1)


class CoachModelOutput(StrictModel):
    explanation: str = Field(min_length=1, max_length=1500)
    suggestions: list[SourcedSuggestion] = Field(max_length=3)


def calculate_metrics(request: CoachRequest) -> CoachMetrics:
    notes = []
    planned = [entry for entry in request.completion if entry.status != "rest"]
    completed = sum(entry.status == "done" for entry in planned)
    completion_rate = round(completed / len(planned) * 100, 1) if planned else None
    if not planned:
        notes.append("Completion data is too little: no planned workout days were supplied.")
    elif len(planned) < 3:
        notes.append("Completion data is limited: fewer than 3 planned workout days were supplied.")

    def trend(field: str, label: str) -> tuple[float | None, int]:
        values = sorted(
            ((entry.date, getattr(entry, field)) for entry in request.progress if getattr(entry, field) is not None),
            key=lambda item: item[0],
        )
        if len(values) < 2:
            notes.append(f"{label} trend is too little data: at least 2 measurements are needed.")
            return None, len(values)
        return round(float(values[-1][1] - values[0][1]), 1), len(values)

    weight_change, weight_count = trend("weight", "Weight")
    waist_change, waist_count = trend("waist", "Waist")
    return CoachMetrics(
        completion_rate_percent=completion_rate,
        completed_days=completed,
        planned_days=len(planned),
        weight_change_kg=weight_change,
        weight_measurements=weight_count,
        waist_change_cm=waist_change,
        waist_measurements=waist_count,
        data_notes=notes,
    )


def coach_prompt(metrics: CoachMetrics, sources: list[dict]) -> str:
    excerpts = "\n\n".join(
        f"[{index}] {source['title']} page {source['page']}:\n{source['text']}"
        for index, source in enumerate(sources, start=1)
    )
    return (
        "Explain the already-calculated progress metrics below. Do not recalculate them, "
        "infer medical causes, or add personal details. State clearly wherever the "
        "data_notes say there is too little or limited data. Give at most 3 practical "
        "suggestions, each grounded in the supplied excerpts and with its source_index. "
        "If no excerpt supports a suggestion, return no suggestions. Do not include names or emails.\n\n"
        f"CALCULATED METRICS:\n{metrics.model_dump()}\n\nGUIDELINE EXCERPTS:\n{excerpts}"
    )


def build_coach_model():
    if not LLM_MODEL:
        raise RuntimeError("model configuration is unavailable")
    return ChatGoogleGenerativeAI(model=LLM_MODEL, api_key=GEMINI_API_KEY, temperature=0)


def generate_coach_output(metrics: CoachMetrics, sources: list[dict]) -> CoachModelOutput:
    model = build_coach_model()
    structured = model.with_structured_output(CoachModelOutput, method="json_schema")
    output = structured.invoke(coach_prompt(metrics, sources))
    if not isinstance(output, CoachModelOutput):
        output = CoachModelOutput.model_validate(output)
    if any(suggestion.source_index > len(sources) for suggestion in output.suggestions):
        raise ValueError("coach output referenced a source that was not retrieved")
    return output
