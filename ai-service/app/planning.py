"""Typed plan request/output models and deterministic plan safety checks."""

from __future__ import annotations

import re
import logging
from time import perf_counter
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from langchain_google_genai import ChatGoogleGenerativeAI

from .config import GEMINI_API_KEY, LLM_MODEL
from .rag import is_quota_error

logger = logging.getLogger("ai-service.plan")
PLAN_MODEL_TIMEOUT_SECONDS = 25.0
PLAN_MODEL_MAX_ATTEMPTS = 2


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


class ModelMeal(BaseModel):
    name: str
    calories: float
    protein: float


class ModelExercise(BaseModel):
    name: str
    sets: int | str
    reps: int | str
    rest: str


class ModelPlanDay(BaseModel):
    day: str
    focus: str
    warmup: str
    exercises: list[ModelExercise]
    cooldown: str


class ModelMealPlan(BaseModel):
    breakfast: ModelMeal
    lunch: ModelMeal
    dinner: ModelMeal
    snacks: ModelMeal


class ModelWorkoutPlan(BaseModel):
    schedule: list[ModelPlanDay]


class ModelPlanOutput(BaseModel):
    mealPlan: ModelMealPlan
    workoutPlan: ModelWorkoutPlan
    notes: str


class PlanGenerationError(Exception):
    pass


_ANIMAL_FOODS = re.compile(
    r"\b(?:chicken|turkey|beef|pork|mutton|lamb|meat|fish|seafood|prawn|shrimp|"
    r"salmon|tuna|cod|sardine|anchovy|mackerel|trout|tilapia|haddock|halibut|basa|catfish|eel|"
    r"egg|eggs|omelet(?:te)?s?|bacon|ham|gelatin)\b",
    re.IGNORECASE,
)
_KETO_HIGH_CARB = re.compile(
    r"\b(?:rice|wheat|bread|roti|naan|pasta|noodle|oats|oatmeal|corn|potato|sweet potato|sugar|honey|lentil|chickpea|beans)\b",
    re.IGNORECASE,
)
_RISKY_EXERCISES = {
    "back": re.compile(
        r"\b(?:deadlifts?|good mornings?|bent[- ]over rows?|barbell rows?|sit[- ]?ups?|crunch(?:es)?|back extensions?|hyperextensions?)\b",
        re.IGNORECASE,
    ),
    "knee": re.compile(
        r"\b(?:runs?|running|sprints?|jump(?:s|ing)?|lunges?|squats?|burpees?|plyometrics?|box jumps?|kneel(?:ing)?)\b",
        re.IGNORECASE,
    ),
}
_TIMED_HOLD_EXERCISE = re.compile(
    r"\b(?:planks?|wall sits?|dead hangs?|l[- ]sits?|hollow holds?|bridge holds?|isometric holds?|static holds?)\b",
    re.IGNORECASE,
)
_SECONDS_DURATION = re.compile(r"\b\d+(?:\.\d+)?\s+seconds?\b", re.IGNORECASE)
_DAIRY_FOODS = re.compile(
    r"\b(?:dairy|lactose|milk|paneer|yogurt|curd|butter|buttermilk|ghee|cheese|cream|whey)\b",
    re.IGNORECASE,
)
_PLANT_MILKS = re.compile(
    r"\b(?:plant(?:[- ]based)?|almond|cashew|soy|soya|oat|coconut|rice|hemp|pea)\s+(?:based\s+)?milk\b",
    re.IGNORECASE,
)
_PLANT_BUTTERS = re.compile(
    r"\b(?:peanut|almond|cashew|walnut|pistachio|sunflower|seed)\s+butter\b",
    re.IGNORECASE,
)
_NUT_FOODS = re.compile(
    r"\b(?:almonds?|cashews?|walnuts?|pistachios?|peanuts?|groundnuts?)\b",
    re.IGNORECASE,
)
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
    "nut": ("almond", "almonds", "cashew", "cashews", "walnut", "walnuts", "pistachio", "pistachios", "peanut", "peanuts", "groundnut", "groundnuts"),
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


def violates_food_restriction(foods: str, term: str) -> bool:
    if term in {"lactose", "dairy"}:
        without_plant_products = _PLANT_MILKS.sub(" ", foods)
        without_plant_products = _PLANT_BUTTERS.sub(" ", without_plant_products)
        return bool(_DAIRY_FOODS.search(without_plant_products))
    if term in {"nut", "nuts", "peanut", "groundnut", "peanuts", "groundnuts"}:
        return bool(_NUT_FOODS.search(foods))
    aliases = _RESTRICTION_ALIASES.get(term, (term, term + "s"))
    return any(re.search(rf"\b{re.escape(alias)}\b", foods) for alias in aliases)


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
    if request.diet == "veg":
        without_egg_free = re.sub(r"\b(?:egg[- ]free|without eggs?)\b", " ", foods)
        if _ANIMAL_FOODS.search(without_egg_free):
            violations.append("meal plan conflicts with vegetarian diet")
    if request.diet == "keto":
        keto_foods = re.sub(r"\b(?:cauliflower|broccoli) rice\b", " ", foods)
        if _KETO_HIGH_CARB.search(keto_foods):
            violations.append("meal plan conflicts with keto diet")

    for raw_term in restriction_terms(request.foodRestrictions):
        term = raw_term[:-1] if raw_term.endswith("s") and len(raw_term) > 3 else raw_term
        if violates_food_restriction(foods, term):
            violations.append("meal plan conflicts with food restrictions")
            break

    if request.injury in _RISKY_EXERCISES:
        exercise_names = " ".join(
            exercise.name for day in plan.workoutPlan.schedule for exercise in day.exercises
        )
        if _RISKY_EXERCISES[request.injury].search(exercise_names):
            violations.append("workout contains an exercise flagged for the declared injury")
    timed_holds = [
        exercise.name for day in plan.workoutPlan.schedule for exercise in day.exercises
        if _TIMED_HOLD_EXERCISE.search(exercise.name) and not _SECONDS_DURATION.search(str(exercise.reps))
    ]
    if timed_holds:
        violations.append("timed hold exercises must specify their duration in seconds, not reps")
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
        "Exclude exercises that could aggravate the declared injury. "
        "For timed holds, put the duration in seconds in the reps field (for example, '30 seconds'), not a rep count. "
        "If evidence is insufficient, "
        "prefer conservative low-risk recommendations. Return exactly the schema fields.\n\n"
        f"PROFILE DATA:\n{profile}\n\nGUIDELINE EXCERPTS:\n{source_context}"
    )


def build_model():
    if not LLM_MODEL:
        raise RuntimeError("model configuration is unavailable")
    thinking_settings = {"thinking_budget": 128} if "2.5" in LLM_MODEL.casefold() else {"thinking_level": "low"}
    return ChatGoogleGenerativeAI(
        model=LLM_MODEL,
        api_key=GEMINI_API_KEY,
        temperature=0,
        **thinking_settings,
    )


def generate_plan(request: PlanRequest, sources: list[dict]) -> PlanOutput:
    model = build_model()
    base_prompt = plan_prompt(request, sources)
    last_error: Exception | None = None
    retry_issues: list[str] = []
    for attempt in range(1, 3):
        try:
            prompt = base_prompt
            if retry_issues:
                prompt += (
                    "\n\nRETRY REQUIREMENTS: The previous output had these schema errors and/or "
                    "safety violations. Correct every item before returning the structured plan:\n- "
                    + "\n- ".join(retry_issues)
                )
            started = perf_counter()
            structured = model.with_structured_output(ModelPlanOutput, method="json_schema")
            output = structured.invoke(
                prompt,
                timeout=PLAN_MODEL_TIMEOUT_SECONDS,
                max_retries=PLAN_MODEL_MAX_ATTEMPTS,
            )
            model_elapsed_ms = (perf_counter() - started) * 1000
            candidate = output.model_dump() if isinstance(output, BaseModel) else output
            try:
                output = PlanOutput.model_validate(candidate)
            except Exception as validation_error:
                logger.info(
                    "plan model attempt=%d elapsed_ms=%.0f outcome=schema_error",
                    attempt,
                    model_elapsed_ms,
                )
                if hasattr(validation_error, "errors"):
                    details = validation_error.errors()
                    retry_issues = [
                        f"schema error at {'.'.join(str(part) for part in issue.get('loc', ())) or 'output'}: {issue.get('msg', 'invalid value')}"
                        for issue in details
                    ]
                else:
                    retry_issues = ["schema error: output did not match the required plan fields"]
                last_error = validation_error
                if attempt < 2:
                    logger.info("plan retrying attempt=%d reason=schema_validation_error", attempt + 1)
                    continue
                break
            violations = plan_violations(output, request)
            if violations:
                logger.info(
                    "plan model attempt=%d elapsed_ms=%.0f outcome=safety_violations count=%d",
                    attempt,
                    model_elapsed_ms,
                    len(violations),
                )
                logger.info("plan validation violations=%s", "; ".join(violations))
                retry_issues = violations
                last_error = ValueError("plan failed deterministic checks")
                if attempt < 2:
                    logger.info("plan retrying attempt=%d reason=safety_violations", attempt + 1)
                    continue
                break
            logger.info(
                "plan model attempt=%d elapsed_ms=%.0f outcome=validated",
                attempt,
                model_elapsed_ms,
            )
            return output
        except Exception as error:
            if is_quota_error(error):
                elapsed_ms = (perf_counter() - started) * 1000
                logger.info(
                    "plan model attempt=%d elapsed_ms=%.0f outcome=quota_error",
                    attempt,
                    elapsed_ms,
                )
                raise
            last_error = error
            if not retry_issues:
                retry_issues = [f"schema error: {type(error).__name__}"]
            elapsed_ms = (perf_counter() - started) * 1000
            logger.info(
                "plan model attempt=%d elapsed_ms=%.0f outcome=model_error type=%s",
                attempt,
                elapsed_ms,
                type(error).__name__,
            )
            if attempt < 2:
                logger.info("plan retrying attempt=%d reason=model_error", attempt + 1)
    raise PlanGenerationError("plan did not pass validation after one retry") from last_error
