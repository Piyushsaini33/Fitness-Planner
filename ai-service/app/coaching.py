"""Python-computed progress metrics and sourced coaching explanations."""

from __future__ import annotations

from datetime import date
import re
from typing import Literal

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
    age: int = Field(ge=13, le=100)
    goal: Literal["maintain", "loss", "gain"]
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


_CALORIE_RESTRICTION_RE = re.compile(
    r"\b(?:calorie deficit|calorie restriction|restrict(?:ing)? calories|"
    r"cut(?:ting)? calories|reduce(?:ing)? calories|lower(?:ing)? calorie intake|"
    r"eat(?:ing)? fewer calories|skip(?:ping)? meals)\b",
    re.IGNORECASE,
)
_INTERNAL_TERM_RE = re.compile(
    r"\b(?:data[_ ]notes?|completion_rate_percent|weight_change_kg|waist_change_cm|source_index)\b",
    re.IGNORECASE,
)


def coach_prompt(request: CoachRequest, metrics: CoachMetrics, sources: list[dict]) -> str:
    excerpts = "\n\n".join(
        f"[{index}] {source['title']} page {source['page']}:\n{source['text']}"
        for index, source in enumerate(sources, start=1)
    )
    return (
        "Explain the already-calculated progress metrics below. Do not recalculate them, "
        "infer medical causes, or add personal details. State clearly wherever the "
        "data sufficiency statements say there is too little or limited information. "
        "Do not mention internal field names, processing notes, or implementation terms. "
        "Give at most 3 practical "
        "suggestions, each grounded in the supplied excerpts and with its source_index. "
        "If no excerpt supports a suggestion, return no suggestions. Do not include names or emails. "
        "Never suggest calorie restriction unless the goal is loss and the person is at least 18.\n\n"
        f"AGE AND GOAL: age={request.age}, goal={request.goal}\n"
        f"CALCULATED METRICS: completion rate={metrics.completion_rate_percent}, "
        f"completed days={metrics.completed_days}, planned days={metrics.planned_days}, "
        f"weight change kg={metrics.weight_change_kg}, weight measurements={metrics.weight_measurements}, "
        f"waist change cm={metrics.waist_change_cm}, waist measurements={metrics.waist_measurements}\n"
        f"DATA SUFFICIENCY: {' '.join(metrics.data_notes) or 'Enough supplied measurements for the shown trends.'}\n\n"
        f"GUIDELINE EXCERPTS:\n{excerpts}"
    )


def build_coach_model():
    if not LLM_MODEL:
        raise RuntimeError("model configuration is unavailable")
    return ChatGoogleGenerativeAI(model=LLM_MODEL, api_key=GEMINI_API_KEY, temperature=0)


def generate_coach_output(request: CoachRequest, metrics: CoachMetrics, sources: list[dict]) -> CoachModelOutput:
    model = build_coach_model()
    structured = model.with_structured_output(CoachModelOutput, method="json_schema")
    output = structured.invoke(coach_prompt(request, metrics, sources))
    if not isinstance(output, CoachModelOutput):
        output = CoachModelOutput.model_validate(output)
    if any(suggestion.source_index > len(sources) for suggestion in output.suggestions):
        raise ValueError("coach output referenced a source that was not retrieved")
    visible_text = " ".join([output.explanation, *(item.text for item in output.suggestions)])
    if _INTERNAL_TERM_RE.search(visible_text):
        raise ValueError("coach output contained internal terminology")
    if (request.goal != "loss" or request.age < 18) and _CALORIE_RESTRICTION_RE.search(visible_text):
        raise ValueError("coach output included disallowed calorie restriction")
    return output
