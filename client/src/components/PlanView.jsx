import React from "react";

function formatReps(value) {
  const text = String(value ?? "");
  return /\bseconds?\b/i.test(text) ? text : `${text} reps`;
}

export default function PlanView({ plan, onDownload, onCompletion }) {
  const data = plan.result;
  const schedule = data?.workoutPlan?.schedule || [];

  function completionFor(day) {
    return plan.completion?.find((item) => item.day === day)?.status || "pending";
  }

  return (
    <article className="plan-card" id="plan">
      <div className="plan-header">
        <div>
          <p className="eyebrow">Daily Calories</p>
          <h2>{plan.profile.calories} kcal</h2>
          <p className="muted">{plan.profile.goal} | {plan.profile.diet} | {plan.profile.time} min</p>
        </div>
        <button type="button" className="ghost-btn" onClick={onDownload}>Download PDF</button>
      </div>

      <section>
        <h3>Meal Plan</h3>
        <div className="meal-grid">
          {["breakfast", "lunch", "dinner", "snacks"].map((mealName) => {
            const meal = data?.mealPlan?.[mealName];
            return (
              <div className="meal-card" key={mealName}>
                <span>{mealName}</span>
                <strong>{meal?.name || "N/A"}</strong>
                <p>{meal?.calories || "-"} | {meal?.protein || "-"} protein</p>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h3>Workout Plan</h3>
        <div className="workout-list">
          {schedule.map((day) => (
            <div className="day-card" key={day.day}>
              <div className="day-heading">
                <h4>{day.day} - {day.focus}</h4>
                <select value={completionFor(day.day)} onChange={(event) => onCompletion(day.day, event.target.value)}>
                  <option value="pending">Pending</option>
                  <option value="done">Done</option>
                  <option value="skipped">Skipped</option>
                  <option value="rest">Rest</option>
                </select>
              </div>
              <p><b>Warm-up:</b> {day.warmup}</p>
              {day.exercises?.length ? (
                <ul>
                  {day.exercises.map((exercise) => (
                    <li key={`${day.day}-${exercise.name}`}>
                      <strong>{exercise.name}</strong>
                      <span>{exercise.sets} sets x {formatReps(exercise.reps)}, rest {exercise.rest}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Rest day</p>
              )}
              <p><b>Cooldown:</b> {day.cooldown}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3>Notes</h3>
        <p>{data?.notes || "No additional notes."}</p>
      </section>
    </article>
  );
}
