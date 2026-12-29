"""Typed plan request/output models and deterministic plan safety checks."""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from langchain_google_genai import ChatGoogleGenerativeAI

from .config import GEMINI_API_KEY, LLM_MODEL
from .rag import is_quota_error


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PlanRequest(StrictModel):
    age: int = Field(ge=13, le=100)
    gender: Literal["male", "female"]
    height: float = Field(ge=80, le=250)
    weight: float = Field(ge=25, le=350)
    activity: float = Field(ge=1.1, le=2.2)
    goal: Literal["maintain", "loss", "gain"]
    diet: Literal["veg", "nonveg", "keto"]
    injury: Literal["none", "back", "knee"]
    time: Literal["15", "30", "60"]
    foodRestrictions: str = Field(default="", max_length=300)
    calories: int = Field(ge=1200, le=6000)

    @field_validator("foodRestrictions", mode="before")
    @classmethod
    def trim_restrictions(cls, value):
        return str(value).strip() if value is not None else ""

    @model_validator(mode="after")
    def reject_unsafe_goals(self):
        if self.age < 18 and self.goal == "loss":
            raise ValueError("weight-loss plans are not available for users under 18")
        return self


class Meal(StrictModel):
    name: str = Field(min_length=1, max_length=300)
    calories: float = Field(gt=0, le=5000)
    protein: float = Field(gt=0, le=5000)

    @field_validator("name", mode="before")
    @classmethod
    def trim_name(cls, value):
        return str(value).strip()


class Exercise(StrictModel):
    name: str = Field(min_length=1, max_length=300)
    sets: int | str
    reps: int | str
    rest: str = Field(min_length=1, max_length=300)

    @field_validator("name", "rest", mode="before")
    @classmethod
    def trim_text(cls, value):
        return str(value).strip()

    @field_validator("sets", "reps", mode="before")
    @classmethod
    def check_set_rep_value(cls, value, info):
        if isinstance(value, str):
            value = value.strip()
            if value.isdigit():
                value = int(value)
            elif not value or len(value) > 300:
                raise ValueError("sets and reps must be a positive integer or non-empty text")
        if isinstance(value, int):
            maximum = 12 if info.field_name == "sets" else 100
            if value < 1 or value > maximum:
                raise ValueError("numeric sets or reps are outside the allowed range")
        return value


class PlanDay(StrictModel):
    day: str = Field(min_length=1, max_length=40)
    focus: str = Field(min_length=1, max_length=300)
    warmup: str = Field(min_length=1, max_length=300)
    exercises: list[Exercise] = Field(max_length=12)
    cooldown: str = Field(min_length=1, max_length=300)

    @field_validator("day", "focus", "warmup", "cooldown", mode="before")
    @classmethod
    def trim_day_text(cls, value):
        return str(value).strip()


class MealPlan(StrictModel):
    breakfast: Meal
    lunch: Meal
    dinner: Meal
    snacks: Meal


class WorkoutPlan(StrictModel):
    schedule: list[PlanDay] = Field(min_length=7, max_length=7)

    @model_validator(mode="after")
    def require_rest_day(self):
        if not any(not day.exercises or "rest" in day.focus.casefold() for day in self.schedule):
            raise ValueError("workout schedule must contain at least one rest day")
        self.schedule = [day.model_copy(update={"day": f"Day {index}"}) for index, day in enumerate(self.schedule, start=1)]
        return self


class PlanOutput(StrictModel):
    mealPlan: MealPlan
    workoutPlan: WorkoutPlan
    notes: str = Field(min_length=1, max_length=1000)

    @field_validator("notes", mode="before")
    @classmethod
    def trim_notes(cls, value):
        return str(value).strip()


class PlanGenerationError(Exception):
    pass


_ANIMAL_FOODS = re.compile(
    r"\b(?:chicken|turkey|beef|pork|mutton|lamb|meat|fish|seafood|prawn|shrimp|egg|eggs|bacon|ham|gelatin)\b",
    re.IGNORECASE,
)
_KETO_HIGH_CARB = re.compile(
    r"\b(?:rice|wheat|bread|roti|naan|pasta|noodle|oats|oatmeal|corn|potato|sweet potato|sugar|honey|lentil|chickpea|beans)\b",
    re.IGNORECASE,
)
_RISKY_EXERCISES = {
    "back": re.compile(
        r"\b(?:deadlift|good morning|bent.over row|barbell row|sit.up|crunch|back extension|hyperextension)\b",
        re.IGNORECASE,
    ),
    "knee": re.compile(
        r"\b(?:run(?:ning)?|sprint|jump(?:ing)?|lunge|squat|burpee|plyometric|box jump)\b",
        re.IGNORECASE,
    ),
}
_RESTRICTION_PREFIX = re.compile(
    r"^(?:no|avoid|without|allergic to|allergy to|intolerant to|intolerance to|"
    r"cannot eat|can't eat|do not eat|don't eat)\s+",
    re.IGNORECASE,
)
_RESTRICTION_ALIASES = {
    "dairy": ("dairy", "milk", "paneer", "yogurt", "curd", "butter", "ghee", "cheese"),
    "gluten": ("gluten", "wheat", "barley", "rye", "bread", "roti", "naan"),
    "peanut": ("peanut", "peanuts", "groundnut", "groundnuts"),
    "soy": ("soy", "soya", "tofu"),
    "shellfish": ("shellfish", "prawn", "shrimp", "crab", "mussel", "clam", "lobster"),
}


def restriction_terms(restrictions: str) -> list[str]:
    terms = []
    for part in re.split(r"[,;/]|\band\b|\bor\b", restrictions.casefold()):
        term = _RESTRICTION_PREFIX.sub("", part.strip())
        term = re.sub(r"[^a-z0-9 -]", " ", term).strip()
        term = re.sub(r"(?:-free|\s+(?:allergy|allergic|intolerance|intolerant))$", "", term).strip()
        if len(term) >= 3 and term not in {"none", "nothing", "no restrictions"}:
            terms.append(term)
    return terms


def meal_text(plan: PlanOutput) -> str:
    return " ".join(getattr(plan.mealPlan, name).name for name in ("breakfast", "lunch", "dinner", "snacks")).casefold()


def plan_violations(plan: PlanOutput, request: PlanRequest) -> list[str]:
    violations = []
    meal_calories = sum(
        getattr(plan.mealPlan, name).calories
        for name in ("breakfast", "lunch", "dinner", "snacks")
    )
    if abs(meal_calories - request.calories) > request.calories * 0.10:
        violations.append("meal calories are outside 10 percent of target")

    foods = meal_text(plan)
    if request.diet == "veg" and _ANIMAL_FOODS.search(foods):
        violations.append("meal plan conflicts with vegetarian diet")
    if request.diet == "keto" and _KETO_HIGH_CARB.search(foods):
        violations.append("meal plan conflicts with keto diet")

    for term in restriction_terms(request.foodRestrictions):
        singular = term[:-1] if term.endswith("s") and len(term) > 3 else term
        aliases = _RESTRICTION_ALIASES.get(singular, (singular, singular + "s"))
        if any(re.search(rf"\b{re.escape(alias)}\b", foods) for alias in aliases):
            violations.append("meal plan conflicts with food restrictions")
            break

    if request.injury in _RISKY_EXERCISES:
        exercise_names = " ".join(
            exercise.name for day in plan.workoutPlan.schedule for exercise in day.exercises
        )
        if _RISKY_EXERCISES[request.injury].search(exercise_names):
            violations.append("workout contains an exercise flagged for the declared injury")
    return violations


def plan_prompt(request: PlanRequest, sources: list[dict]) -> str:
    source_context = "\n\n".join(
        f"[{index}] {source['title']} page {source['page']}:\n{source['text']}"
        for index, source in enumerate(sources, start=1)
    )
    profile = request.model_dump()
    return (
        "Create a safe seven-day fitness and meal plan using the supplied guideline excerpts. "
        "Use only age, gender, height, weight, activity, goal, diet, injury, time, foodRestrictions, "
        "and calories from the profile. Do not request or invent a name or email. Include at least "
        "one complete rest day. Keep total calories across breakfast, lunch, dinner, and snacks "
        "within 10 percent of the calorie target. Respect the selected diet and every food restriction. "
        "Exclude exercises that could aggravate the declared injury. If evidence is insufficient, "
        "prefer conservative low-risk recommendations. Return exactly the schema fields.\n\n"
        f"PROFILE DATA:\n{profile}\n\nGUIDELINE EXCERPTS:\n{source_context}"
    )


def build_model():
    if not LLM_MODEL:
        raise RuntimeError("model configuration is unavailable")
    return ChatGoogleGenerativeAI(model=LLM_MODEL, api_key=GEMINI_API_KEY, temperature=0)


def generate_plan(request: PlanRequest, sources: list[dict]) -> PlanOutput:
    model = build_model()
    prompt = plan_prompt(request, sources)
    last_error: Exception | None = None
    for _attempt in range(2):
        try:
            structured = model.with_structured_output(PlanOutput, method="json_schema")
            output = structured.invoke(prompt)
            if not isinstance(output, PlanOutput):
                output = PlanOutput.model_validate(output)
            violations = plan_violations(output, request)
            if violations:
                raise ValueError("plan failed safety and profile checks")
            return output
        except Exception as error:
            if is_quota_error(error):
                raise
            last_error = error
    raise PlanGenerationError("plan did not pass validation after one retry") from last_error
