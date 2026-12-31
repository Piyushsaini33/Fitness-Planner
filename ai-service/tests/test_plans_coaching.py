from datetime import date
import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import main
from app.coaching import (
    CoachModelOutput,
    CoachRequest,
    SourcedSuggestion,
    calculate_metrics,
    generate_coach_output,
)
from app import planning
from app.planning import (
    PlanDay,
    PlanGenerationError,
    PlanOutput,
    PlanRequest,
    Exercise,
    Meal,
    MealPlan,
    WorkoutPlan,
    ModelPlanOutput,
    PLAN_MODEL_MAX_ATTEMPTS,
    PLAN_MODEL_TIMEOUT_SECONDS,
    generate_plan,
    plan_violations,
    restriction_terms,
    violates_food_restriction,
)


client = TestClient(main.app)
SECRET = "unit-test-only-secret"
HEADERS = {"X-Service-Secret": SECRET}


def profile(**updates):
    values = {
        "age": 28,
        "gender": "female",
        "height": 165,
        "weight": 65,
        "activity": 1.4,
        "goal": "maintain",
        "diet": "veg",
        "injury": "none",
        "time": "30",
        "foodRestrictions": "",
        "calories": 2000,
    }
    values.update(updates)
    return PlanRequest(**values)


def plan_output(calories_each=500, meal_names=None, exercises=None, rest_day=True):
    meal_names = meal_names or ["Vegetable bowl", "Paneer and salad", "Lentil soup", "Yogurt and berries"]
    meals = [Meal(name=name, calories=calories_each, protein=20) for name in meal_names]
    days = []
    for number in range(1, 8):
        is_rest = rest_day and number == 7
        day_exercises = [] if is_rest else (exercises or [Exercise(name="Push-up", sets=3, reps=10, rest="60 seconds")])
        days.append(PlanDay(
            day=f"Day {number}", focus="Rest" if is_rest else "Strength",
            warmup="Easy warmup", exercises=day_exercises, cooldown="Easy cooldown",
        ))
    return PlanOutput(
        mealPlan=MealPlan(breakfast=meals[0], lunch=meals[1], dinner=meals[2], snacks=meals[3]),
        workoutPlan=WorkoutPlan(schedule=days), notes="Sleep and hydrate consistently.",
    )


def auth(monkeypatch):
    monkeypatch.setattr(main, "AI_SERVICE_SECRET", SECRET)


def test_plan_request_rejects_low_calories_and_underage_weight_loss():
    with pytest.raises(ValidationError):
        profile(calories=1199)
    with pytest.raises(ValidationError):
        profile(age=17, goal="loss")


def test_plan_request_rejects_name_and_email_fields():
    values = profile().model_dump()
    values["name"] = "not sent"
    values["email"] = "not-sent@example.test"
    with pytest.raises(ValidationError):
        PlanRequest(**values)
    with pytest.raises(ValidationError):
        CoachRequest(name="not sent", email="not-sent@example.test")


def test_plan_output_requires_seven_days_and_a_rest_day():
    output = plan_output()
    assert len(output.workoutPlan.schedule) == 7
    with pytest.raises(ValidationError):
        plan_output(rest_day=False)


def test_plan_checks_calories_diet_restrictions_and_injury():
    request = profile(injury="knee", foodRestrictions="peanuts")
    unsafe = plan_output(
        calories_each=300,
        meal_names=["Peanut smoothie", "Chicken salad", "Rice bowl", "Yogurt"],
        exercises=[Exercise(name="Jump squats", sets=3, reps=10, rest="60 seconds")],
    )
    errors = plan_violations(unsafe, request)
    assert any("calories" in error for error in errors)
    assert any("vegetarian" in error for error in errors)
    assert any("food restrictions" in error for error in errors)
    assert any("declared injury" in error for error in errors)


def test_plan_checks_keto_foods():
    keto_request = profile(diet="keto")
    output = plan_output(meal_names=["Oatmeal", "Paneer", "Vegetable soup", "Yogurt"])
    assert any("keto" in error for error in plan_violations(output, keto_request))


def test_knee_injury_rejects_kneeling_exercises():
    output = plan_output(exercises=[Exercise(name="Kneeling push-up", sets=3, reps=10, rest="60 seconds")])
    assert any("declared injury" in error for error in plan_violations(output, profile(injury="knee")))


def test_timed_holds_require_seconds_instead_of_repetitions():
    invalid = plan_output(exercises=[Exercise(name="Plank", sets=3, reps=30, rest="60 seconds")])
    valid = plan_output(exercises=[Exercise(name="Plank", sets=3, reps="30 seconds", rest="60 seconds")])
    assert any("duration in seconds" in error for error in plan_violations(invalid, profile()))
    assert not any("duration in seconds" in error for error in plan_violations(valid, profile()))


@pytest.mark.parametrize("exercise", ["squats", "lunges", "burpees", "deadlifts", "crunches", "sit-ups", "jumps"])
def test_injury_filters_cover_plural_and_variant_exercise_names(exercise):
    injury = "back" if exercise in {"deadlifts", "crunches", "sit-ups"} else "knee"
    output = plan_output(exercises=[Exercise(name=exercise, sets=3, reps=10, rest="60 seconds")])
    assert any("declared injury" in error for error in plan_violations(output, profile(injury=injury)))


@pytest.mark.parametrize("food", ["almond", "cashew", "walnut", "pistachio", "peanut", "groundnut"])
def test_nut_allergy_covers_requested_foods(food):
    assert violates_food_restriction(f"{food} snack", "nut")


@pytest.mark.parametrize("food", ["almond milk", "oat milk", "soy milk", "peanut butter"])
def test_lactose_restriction_allows_plant_milk_and_peanut_butter(food):
    assert not violates_food_restriction(food, "lactose")


def test_lactose_means_dairy_and_detects_yogurt():
    assert "lactose" in restriction_terms("lactose intolerance")
    assert violates_food_restriction("plain yogurt", "lactose")


@pytest.mark.parametrize("food", ["salmon", "tuna", "cod", "sardine", "anchovy", "mackerel", "trout", "tilapia", "omelette"])
def test_vegetarian_filter_catches_common_fish_and_omelette(food):
    output = plan_output(meal_names=[food, "Lentil bowl", "Vegetable soup", "Fruit"])
    assert any("vegetarian" in error for error in plan_violations(output, profile(diet="veg")))


@pytest.mark.parametrize("food", ["Egg-free pancakes", "Cauliflower rice bowl"])
def test_allowed_food_phrases_do_not_trigger_vegetarian_or_keto_checks(food):
    diet = "keto" if "cauliflower" in food.casefold() else "veg"
    side_meals = ["Vegetable bowl", "Lentil soup", "Yogurt and berries"] if diet == "veg" else ["Avocado salad", "Paneer", "Berry bowl"]
    output = plan_output(meal_names=[food, *side_meals])
    assert not any(("keto" if diet == "keto" else "vegetarian") in error for error in plan_violations(output, profile(diet=diet)))


def test_plan_retries_once_after_rule_failure_then_accepts_valid_output(monkeypatch):
    request = profile()
    invalid = plan_output(calories_each=300)
    valid = plan_output()

    class FakeModel:
        calls = 0
        method = None

        def with_structured_output(self, schema, method):
            assert schema is ModelPlanOutput
            self.method = method
            return self

        prompts = []

        def invoke(self, prompt, **call_options):
            assert call_options == {"timeout": 25.0, "max_retries": 2}
            self.prompts.append(prompt)
            self.calls += 1
            return invalid if self.calls == 1 else valid

    fake = FakeModel()
    monkeypatch.setattr("app.planning.build_model", lambda: fake)
    result = generate_plan(request, [{"title": "guide.pdf", "page": 1, "text": "Activity guidance"}])
    assert result == valid
    assert fake.calls == 2
    assert fake.method == "json_schema"
    assert "meal calories are outside 10 percent of target" in fake.prompts[1]


def test_plan_uses_unconstrained_model_schema_then_strictly_validates_retry(monkeypatch, caplog):
    class FakeModel:
        calls = 0
        prompts = []

        def with_structured_output(self, schema, method):
            assert schema is ModelPlanOutput
            schema_json = schema.model_json_schema()
            assert "minLength" not in str(schema_json)
            assert "maxLength" not in str(schema_json)
            assert "minItems" not in str(schema_json)
            assert "maxItems" not in str(schema_json)
            assert "minimum" not in str(schema_json)
            assert "maximum" not in str(schema_json)
            return self

        def invoke(self, prompt, **call_options):
            assert call_options == {"timeout": 25.0, "max_retries": 2}
            self.prompts.append(prompt)
            self.calls += 1
            value = plan_output().model_dump()
            if self.calls == 1:
                value["workoutPlan"]["schedule"] = value["workoutPlan"]["schedule"][:6]
            return value

    fake = FakeModel()
    monkeypatch.setattr("app.planning.build_model", lambda: fake)
    with caplog.at_level(logging.INFO, logger="ai-service.plan"):
        output = generate_plan(profile(), [{"title": "guide.pdf", "page": 1, "text": "Guide"}])
    assert isinstance(output, PlanOutput)
    assert fake.calls == 2
    assert "schema error at workoutPlan.schedule" in fake.prompts[1]
    assert "plan model attempt=1 elapsed_ms=" in caplog.text
    assert "plan retrying attempt=2 reason=schema_validation_error" in caplog.text
    assert "profile" not in caplog.text.casefold()


def test_plan_safe_error_after_two_invalid_outputs(monkeypatch):
    class FakeModel:
        calls = 0

        def with_structured_output(self, _schema, method):
            return self

        def invoke(self, _prompt, **call_options):
            assert call_options == {"timeout": 25.0, "max_retries": 2}
            self.calls += 1
            return plan_output(calories_each=300)

    fake = FakeModel()
    monkeypatch.setattr("app.planning.build_model", lambda: fake)
    with pytest.raises(PlanGenerationError):
        generate_plan(profile(), [{"title": "guide.pdf", "page": 1, "text": "Guidance"}])
    assert fake.calls == 2


def test_plan_model_uses_low_thinking_level(monkeypatch):
    captured = {}

    def fake_model(**options):
        captured.update(options)
        return object()

    monkeypatch.setattr(planning, "LLM_MODEL", "test-model")
    monkeypatch.setattr(planning, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(planning, "ChatGoogleGenerativeAI", fake_model)
    planning.build_model()
    assert captured["thinking_level"] == "low"
    assert captured["temperature"] == 0
    assert PLAN_MODEL_TIMEOUT_SECONDS * PLAN_MODEL_MAX_ATTEMPTS * 2 + 35 < 180


def test_plan_uses_low_thinking_budget_for_25_series(monkeypatch):
    captured = {}

    def fake_model(**options):
        captured.update(options)
        return object()

    monkeypatch.setattr(planning, "LLM_MODEL", "gemini-2.5-flash")
    monkeypatch.setattr(planning, "GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(planning, "ChatGoogleGenerativeAI", fake_model)
    planning.build_model()
    assert captured["thinking_budget"] == 128
    assert "thinking_level" not in captured


def test_plan_route_requires_secret_and_returns_same_shape(monkeypatch, caplog):
    auth(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda query: [{
        "text": "Guidelines", "source": "guide.pdf", "page": 1, "score": 0.9,
    }])
    expected = plan_output()
    monkeypatch.setattr(main, "generate_plan", lambda _request, _sources: expected)

    with caplog.at_level(logging.INFO, logger="ai-service.ask"):
        response = client.post("/plan", headers=HEADERS, json=profile().model_dump())
    assert response.status_code == 200
    assert set(response.json()) == {"mealPlan", "workoutPlan", "notes"}
    assert len(response.json()["workoutPlan"]["schedule"]) == 7
    assert "plan retrieval elapsed_ms=" in caplog.text
    assert "outcome=success" in caplog.text
    assert "age" not in caplog.text.casefold()


def test_plan_route_rejects_underage_weight_loss_before_retrieval(monkeypatch):
    auth(monkeypatch)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _query: (_ for _ in ()).throw(AssertionError("retrieval must not run")))
    values = profile(age=17).model_dump()
    values["goal"] = "loss"
    response = client.post("/plan", headers=HEADERS, json=values)
    assert response.status_code == 422


def test_plan_route_turns_quota_error_into_429(monkeypatch):
    auth(monkeypatch)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _query: [{"text": "Guideline", "source": "guide.pdf", "page": 1, "score": 0.9}])
    def quota(*_args):
        raise RuntimeError("RESOURCE_EXHAUSTED quota")
    monkeypatch.setattr(main, "generate_plan", quota)
    response = client.post("/plan", headers=HEADERS, json=profile().model_dump())
    assert response.status_code == 429


def test_coach_metrics_are_computed_in_python_and_ignore_rest_days():
    request = CoachRequest(
        age=34,
        goal="maintain",
        completion=[
            {"day": "Day 1", "status": "done"},
            {"day": "Day 2", "status": "pending"},
            {"day": "Day 3", "status": "rest"},
            {"day": "Day 4", "status": "skipped"},
        ],
        progress=[
            {"date": "2026-01-01", "weight": 80, "waist": 90},
            {"date": "2026-01-08", "weight": 79, "waist": 88},
        ],
    )
    metrics = calculate_metrics(request)
    assert metrics.completion_rate_percent == 33.3
    assert metrics.planned_days == 3
    assert metrics.weight_change_kg == -1
    assert metrics.waist_change_cm == -2


def test_coach_insufficient_data_returns_without_model_call(monkeypatch):
    auth(monkeypatch)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _query: (_ for _ in ()).throw(AssertionError("model retrieval must not run")))
    response = client.post("/coach", headers=HEADERS, json={"age": 30, "goal": "maintain"})
    assert response.status_code == 200
    assert response.json()["suggestions"] == []
    assert "too little progress data" in response.json()["explanation"]
    assert "data_notes" not in response.json()
    assert "data notes" not in response.json()["explanation"].casefold()


def test_coach_logs_exception_type_and_message_without_profile_or_secret(monkeypatch, caplog):
    auth(monkeypatch)

    def fail_retrieval(_query):
        raise RuntimeError(f"network failed for weight 80 and date 2026-05-01; credential {SECRET}")

    monkeypatch.setattr(main, "retrieve_chunks", fail_retrieval)
    body = {
        "age": 30,
        "goal": "maintain",
        "completion": [{"day": "Day 1", "status": "done"}],
        "progress": [{"date": "2026-05-01", "weight": 80}],
    }
    with caplog.at_level(logging.ERROR, logger="ai-service.ask"):
        response = client.post("/coach", headers=HEADERS, json=body)

    assert response.status_code == 502
    assert "type=RuntimeError" in caplog.text
    assert "network failed" in caplog.text
    assert "80" not in caplog.text
    assert "2026-05-01" not in caplog.text
    assert SECRET not in caplog.text


def test_coach_suggestions_are_limited_and_sources_follow_source_index(monkeypatch):
    auth(monkeypatch)
    monkeypatch.setattr(main, "WEAK_EVIDENCE_THRESHOLD", 0.55)
    monkeypatch.setattr(main, "retrieve_chunks", lambda _query: [
        {"text": "Evidence A", "source": "a.pdf", "page": 1, "score": 0.9},
        {"text": "Evidence B", "source": "b.pdf", "page": 2, "score": 0.9},
    ])
    monkeypatch.setattr(main, "generate_coach_output", lambda _request, _metrics, _sources: CoachModelOutput(
        explanation="Completion was modest; one progress measure is unavailable.",
        suggestions=[SourcedSuggestion(text="Build a consistent activity routine.", source_index=2)],
    ))
    response = client.post("/coach", headers=HEADERS, json={
        "age": 30,
        "goal": "maintain",
        "completion": [{"day": "Day 1", "status": "done"}],
        "progress": [{"date": "2026-01-01", "weight": 80}, {"date": "2026-01-08", "weight": 79}],
    })
    assert response.status_code == 200
    assert len(response.json()["suggestions"]) <= 3
    assert response.json()["suggestions"][0]["source"] == {"title": "b.pdf", "page": 2}
    assert response.json()["sources"] == [{"title": "b.pdf", "page": 2}]
    assert "too little waist history" in response.json()["explanation"]
    assert "data_notes" not in response.json()["metrics"]


@pytest.mark.parametrize("age,goal", [(17, "loss"), (30, "maintain"), (30, "gain")])
def test_coach_rejects_calorie_restriction_unless_adult_weight_loss(monkeypatch, age, goal):
    class FakeModel:
        def with_structured_output(self, _schema, method):
            assert method == "json_schema"
            return self

        def invoke(self, _prompt):
            return CoachModelOutput(
                explanation="Try a calorie deficit for progress.", suggestions=[]
            )

    monkeypatch.setattr("app.coaching.build_coach_model", FakeModel)
    request = CoachRequest(age=age, goal=goal)
    with pytest.raises(ValueError, match="disallowed calorie restriction"):
        generate_coach_output(request, calculate_metrics(request), [{"title": "guide.pdf", "page": 1, "text": "Guide"}])


def test_adult_weight_loss_can_receive_grounded_calorie_restriction(monkeypatch):
    class FakeModel:
        def with_structured_output(self, _schema, method):
            return self

        def invoke(self, _prompt):
            return CoachModelOutput(explanation="A modest calorie deficit may support your stated goal.", suggestions=[])

    monkeypatch.setattr("app.coaching.build_coach_model", FakeModel)
    request = CoachRequest(age=30, goal="loss")
    output = generate_coach_output(request, calculate_metrics(request), [{"title": "guide.pdf", "page": 1, "text": "Guide"}])
    assert "calorie deficit" in output.explanation


def test_coach_prompt_and_output_exclude_internal_terminology(monkeypatch):
    class FakeModel:
        def with_structured_output(self, _schema, method):
            return self

        def invoke(self, prompt):
            assert "age=16, goal=maintain" in prompt
            assert "data_notes" not in prompt
            return CoachModelOutput(explanation="The data_notes show limited results.", suggestions=[])

    monkeypatch.setattr("app.coaching.build_coach_model", FakeModel)
    request = CoachRequest(age=16, goal="maintain")
    with pytest.raises(ValueError, match="internal terminology"):
        generate_coach_output(request, calculate_metrics(request), [{"title": "guide.pdf", "page": 1, "text": "Guide"}])


def test_both_new_routes_require_service_secret(monkeypatch):
    auth(monkeypatch)
    body = profile().model_dump()
    assert client.post("/plan", json=body).status_code == 401
    assert client.post("/coach", json={"age": 30, "goal": "maintain"}).status_code == 401
