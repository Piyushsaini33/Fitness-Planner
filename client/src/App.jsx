import React, { useEffect, useMemo, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";

const initialProfile = {
  age: "",
  gender: "",
  height: "",
  weight: "",
  activity: "",
  goal: "",
  diet: "",
  injury: "",
  time: "",
  foodRestrictions: ""
};

const initialProgress = {
  date: new Date().toISOString().slice(0, 10),
  weight: "",
  waist: "",
  chest: "",
  notes: ""
};

function calculateCalories(profile) {
  const age = Number(profile.age);
  const height = Number(profile.height);
  const weight = Number(profile.weight);
  const activity = Number(profile.activity);
  const bmr = profile.gender === "male"
    ? 10 * weight + 6.25 * height - 5 * age + 5
    : 10 * weight + 6.25 * height - 5 * age - 161;

  if (profile.goal === "loss") return Math.round(bmr * activity - 500);
  if (profile.goal === "gain") return Math.round(bmr * activity + 500);
  return Math.round(bmr * activity);
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function cleanProfile(profile) {
  return {
    ...profile,
    age: profile.age ? Number(profile.age) : "",
    height: profile.height ? Number(profile.height) : "",
    weight: profile.weight ? Number(profile.weight) : "",
    activity: profile.activity ? Number(profile.activity) : "",
    calories: calculateCalories(profile)
  };
}

export default function App() {
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "", token: "" });
  const [auth, setAuth] = useState(() => {
    const saved = localStorage.getItem("fitness-auth");
    return saved ? JSON.parse(saved) : null;
  });
  const [profile, setProfile] = useState(initialProfile);
  const [plans, setPlans] = useState([]);
  const [progress, setProgress] = useState([]);
  const [progressForm, setProgressForm] = useState(initialProgress);
  const [activePlan, setActivePlan] = useState(null);
  const [activeTab, setActiveTab] = useState("planner");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const calories = useMemo(() => {
    const ready = profile.age && profile.gender && profile.height && profile.weight && profile.activity && profile.goal;
    return ready ? calculateCalories(profile) : null;
  }, [profile]);

  useEffect(() => {
    if (!auth?.token) return;
    const savedProfile = auth.user?.profile || {};
    setProfile({ ...initialProfile, ...savedProfile });
    fetchPlans();
    fetchProgress();
  }, [auth?.token]);

  async function api(path, options = {}) {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        ...options.headers
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = typeof data.details === "string"
        ? data.details
        : data.details?.error?.message || data.details?.message;
      throw new Error(details ? `${data.error || "Request failed"}: ${details}` : data.error || "Request failed");
    }
    return data;
  }

  function saveAuth(data) {
    localStorage.setItem("fitness-auth", JSON.stringify(data));
    setAuth(data);
  }

  async function handleAuth(event) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      if (authMode === "forgot") {
        const data = await api("/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: authForm.email })
        });
        setAuthForm((current) => ({ ...current, token: data.resetToken || "" }));
        setMessage(data.resetToken ? `Reset token: ${data.resetToken}` : data.message);
        return;
      }

      if (authMode === "reset") {
        const data = await api("/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({ token: authForm.token, password: authForm.password })
        });
        saveAuth(data);
        setAuthForm({ name: "", email: "", password: "", token: "" });
        return;
      }

      const payload = authMode === "register"
        ? authForm
        : { email: authForm.email, password: authForm.password };
      const data = await api(`/auth/${authMode}`, {
        method: "POST",
        body: JSON.stringify(payload)
      });

      saveAuth(data);
      setAuthForm({ name: "", email: "", password: "", token: "" });
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function fetchPlans() {
    try {
      const data = await api("/plans");
      setPlans(data.plans);
      setActivePlan((current) => current || data.plans[0] || null);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function fetchProgress() {
    try {
      const data = await api("/progress");
      setProgress(data.entries);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const data = await api("/auth/profile", {
        method: "PATCH",
        body: JSON.stringify(profile)
      });
      const nextAuth = { ...auth, user: data.user };
      saveAuth(nextAuth);
      setMessage("Profile saved.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function generatePlan(event) {
    event.preventDefault();
    setLoading(true);
    setMessage("Creating your plan...");

    try {
      const payload = cleanProfile(profile);
      const data = await api("/plans/generate", {
        method: "POST",
        body: JSON.stringify(payload)
      });

      setActivePlan(data.plan);
      setPlans((current) => [data.plan, ...current]);
      setMessage("Plan saved to your account.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function regeneratePlan(event) {
    event.preventDefault();
    if (!activePlan) return;
    setLoading(true);
    setMessage("Regenerating selected plan...");

    try {
      const payload = cleanProfile(profile);
      const data = await api(`/plans/${activePlan._id}/regenerate`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setActivePlan(data.plan);
      setPlans((current) => current.map((plan) => plan._id === data.plan._id ? data.plan : plan));
      setMessage("Plan regenerated.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function updateCompletion(day, status) {
    if (!activePlan) return;

    try {
      const data = await api(`/plans/${activePlan._id}/completion`, {
        method: "PATCH",
        body: JSON.stringify({ day, status })
      });
      setActivePlan(data.plan);
      setPlans((current) => current.map((plan) => plan._id === data.plan._id ? data.plan : plan));
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function addProgress(event) {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const payload = {
        ...progressForm,
        weight: progressForm.weight ? Number(progressForm.weight) : undefined,
        waist: progressForm.waist ? Number(progressForm.waist) : undefined,
        chest: progressForm.chest ? Number(progressForm.chest) : undefined
      };
      const data = await api("/progress", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setProgress((current) => [data.entry, ...current]);
      setProgressForm(initialProgress);
      setMessage("Progress entry saved.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function deletePlan(id) {
    try {
      await api(`/plans/${id}`, { method: "DELETE" });
      setPlans((current) => current.filter((plan) => plan._id !== id));
      setActivePlan((current) => (current?._id === id ? null : current));
    } catch (error) {
      setMessage(error.message);
    }
  }

  function loadPlanForEdit(plan) {
    setActivePlan(plan);
    setProfile({ ...initialProfile, ...plan.profile });
    setActiveTab("planner");
  }

  function logout() {
    localStorage.removeItem("fitness-auth");
    setAuth(null);
    setPlans([]);
    setProgress([]);
    setActivePlan(null);
  }

  function downloadPDF() {
    const planNode = document.getElementById("plan");
    if (!planNode || !window.html2pdf) return;

    window.html2pdf().set({
      margin: 8,
      filename: "fitness-plan.pdf",
      image: { type: "jpeg", quality: 1 },
      html2canvas: { scale: 2, backgroundColor: "#ffffff" },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }
    }).from(planNode).save();
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Fitness AI</p>
          <h1>AI Fitness Planner</h1>
        </div>
        {auth && (
          <div className="account">
            <span>{auth.user.name}</span>
            <button type="button" className="ghost-btn" onClick={logout}>Logout</button>
          </div>
        )}
      </header>

      {!auth ? (
        <AuthView
          authMode={authMode}
          setAuthMode={setAuthMode}
          authForm={authForm}
          setAuthForm={setAuthForm}
          handleAuth={handleAuth}
          loading={loading}
          message={message}
        />
      ) : (
        <>
          <nav className="main-tabs" aria-label="Dashboard sections">
            {["planner", "profile", "progress", "history"].map((tab) => (
              <button key={tab} type="button" className={activeTab === tab ? "active" : ""} onClick={() => setActiveTab(tab)}>
                {tab}
              </button>
            ))}
          </nav>

          {activeTab === "planner" && (
            <main className="dashboard">
              <section className="planner-panel">
                <PlannerForm
                  profile={profile}
                  setProfile={setProfile}
                  calories={calories}
                  loading={loading}
                  onGenerate={generatePlan}
                  onRegenerate={regeneratePlan}
                  hasActivePlan={Boolean(activePlan)}
                />
                {message && <p className="message">{message}</p>}
              </section>

              <section className="results-panel">
                {activePlan ? (
                  <PlanView plan={activePlan} onDownload={downloadPDF} onCompletion={updateCompletion} />
                ) : (
                  <div className="empty-state">
                    <h2>No plan selected</h2>
                    <p>Generate a new plan or choose one from your history.</p>
                  </div>
                )}
              </section>

              <HistoryPanel plans={plans} activePlan={activePlan} onSelect={setActivePlan} onEdit={loadPlanForEdit} onDelete={deletePlan} />
            </main>
          )}

          {activeTab === "profile" && (
            <main className="two-column">
              <section className="planner-panel">
                <form onSubmit={saveProfile} className="planner-form">
                  <div className="panel-title">
                    <p className="eyebrow">Profile</p>
                    <h2>Saved defaults</h2>
                  </div>
                  <ProfileFields profile={profile} setProfile={setProfile} />
                  <button type="submit" className="primary-btn" disabled={loading}>Save profile</button>
                </form>
                {message && <p className="message">{message}</p>}
              </section>
              <section className="results-panel info-panel">
                <h2>Profile shortcuts</h2>
                <p>These values prefill the planner whenever you log in. You can still edit a single plan before generating or regenerating.</p>
              </section>
            </main>
          )}

          {activeTab === "progress" && (
            <main className="two-column">
              <section className="planner-panel">
                <form className="planner-form" onSubmit={addProgress}>
                  <div className="panel-title">
                    <p className="eyebrow">Progress</p>
                    <h2>New entry</h2>
                  </div>
                  <div className="form-grid">
                    <input type="date" value={progressForm.date} onChange={(event) => setProgressForm({ ...progressForm, date: event.target.value })} required />
                    <input type="number" placeholder="Weight (kg)" value={progressForm.weight} onChange={(event) => setProgressForm({ ...progressForm, weight: event.target.value })} />
                    <input type="number" placeholder="Waist (cm)" value={progressForm.waist} onChange={(event) => setProgressForm({ ...progressForm, waist: event.target.value })} />
                    <input type="number" placeholder="Chest (cm)" value={progressForm.chest} onChange={(event) => setProgressForm({ ...progressForm, chest: event.target.value })} />
                    <input placeholder="Notes" value={progressForm.notes} onChange={(event) => setProgressForm({ ...progressForm, notes: event.target.value })} />
                  </div>
                  <button type="submit" className="primary-btn" disabled={loading}>Save progress</button>
                </form>
                {message && <p className="message">{message}</p>}
              </section>
              <ProgressList entries={progress} />
            </main>
          )}

          {activeTab === "history" && (
            <main className="two-column">
              <HistoryPanel plans={plans} activePlan={activePlan} onSelect={setActivePlan} onEdit={loadPlanForEdit} onDelete={deletePlan} expanded />
              <section className="results-panel">
                {activePlan ? <PlanView plan={activePlan} onDownload={downloadPDF} onCompletion={updateCompletion} /> : <div className="empty-state"><h2>No plan selected</h2></div>}
              </section>
            </main>
          )}
        </>
      )}
    </div>
  );
}

function AuthView({ authMode, setAuthMode, authForm, setAuthForm, handleAuth, loading, message }) {
  return (
    <main className="auth-layout">
      <section className="intro-panel">
        <p className="eyebrow">Personal plans, saved properly</p>
        <h2>Log in to generate workout and meal plans that stay with your account.</h2>
        <p>Track profile defaults, progress entries, saved plans, and workout completion in MongoDB.</p>
      </section>

      <form className="auth-card" onSubmit={handleAuth}>
        <div className="tabs auth-tabs" role="tablist" aria-label="Authentication mode">
          {["login", "register", "forgot", "reset"].map((mode) => (
            <button key={mode} type="button" className={authMode === mode ? "active" : ""} onClick={() => setAuthMode(mode)}>
              {mode === "forgot" ? "Forgot" : mode}
            </button>
          ))}
        </div>

        {authMode === "register" && (
          <label>
            Name
            <input value={authForm.name} onChange={(event) => setAuthForm({ ...authForm, name: event.target.value })} required />
          </label>
        )}

        {authMode !== "reset" && (
          <label>
            Email
            <input type="email" value={authForm.email} onChange={(event) => setAuthForm({ ...authForm, email: event.target.value })} required />
          </label>
        )}

        {authMode === "reset" && (
          <label>
            Reset token
            <input value={authForm.token} onChange={(event) => setAuthForm({ ...authForm, token: event.target.value })} required />
          </label>
        )}

        {authMode !== "forgot" && (
          <label>
            Password
            <input type="password" minLength="6" value={authForm.password} onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })} required />
          </label>
        )}

        {message && <p className="message error">{message}</p>}
        <button type="submit" className="primary-btn" disabled={loading}>
          {loading ? "Please wait..." : authMode === "login" ? "Login" : authMode === "register" ? "Create account" : authMode === "forgot" ? "Get reset token" : "Reset password"}
        </button>
      </form>
    </main>
  );
}

function PlannerForm({ profile, setProfile, calories, loading, onGenerate, onRegenerate, hasActivePlan }) {
  return (
    <form onSubmit={onGenerate} className="planner-form">
      <div className="panel-title">
        <p className="eyebrow">Create Plan</p>
        <h2>Your details</h2>
      </div>
      <ProfileFields profile={profile} setProfile={setProfile} />
      <div className="form-footer">
        <div>
          <span className="muted">Estimated calories</span>
          <strong>{calories ? `${calories} kcal` : "Fill details"}</strong>
        </div>
        <div className="button-stack">
          <button type="submit" className="primary-btn" disabled={loading}>{loading ? "Generating..." : "Generate"}</button>
          <button type="button" className="ghost-btn" disabled={loading || !hasActivePlan} onClick={onRegenerate}>Regenerate</button>
        </div>
      </div>
    </form>
  );
}

function ProfileFields({ profile, setProfile }) {
  return (
    <div className="form-grid">
      <input type="number" min="1" placeholder="Age" value={profile.age} onChange={(event) => setProfile({ ...profile, age: event.target.value })} required />
      <select value={profile.gender} onChange={(event) => setProfile({ ...profile, gender: event.target.value })} required>
        <option value="">Gender</option>
        <option value="male">Male</option>
        <option value="female">Female</option>
      </select>
      <input type="number" min="1" placeholder="Height (cm)" value={profile.height} onChange={(event) => setProfile({ ...profile, height: event.target.value })} required />
      <input type="number" min="1" placeholder="Weight (kg)" value={profile.weight} onChange={(event) => setProfile({ ...profile, weight: event.target.value })} required />
      <select value={profile.activity} onChange={(event) => setProfile({ ...profile, activity: event.target.value })} required>
        <option value="">Activity level</option>
        <option value="1.2">Sedentary</option>
        <option value="1.375">Light activity</option>
        <option value="1.55">Moderate</option>
        <option value="1.725">Heavy</option>
      </select>
      <select value={profile.goal} onChange={(event) => setProfile({ ...profile, goal: event.target.value })} required>
        <option value="">Goal</option>
        <option value="maintain">Maintain</option>
        <option value="loss">Weight loss</option>
        <option value="gain">Weight gain</option>
      </select>
      <select value={profile.diet} onChange={(event) => setProfile({ ...profile, diet: event.target.value })} required>
        <option value="">Food preference</option>
        <option value="veg">Vegetarian</option>
        <option value="nonveg">Non-veg</option>
        <option value="keto">Keto</option>
      </select>
      <select value={profile.injury} onChange={(event) => setProfile({ ...profile, injury: event.target.value })} required>
        <option value="">Past injury</option>
        <option value="none">No injury</option>
        <option value="back">Back pain</option>
        <option value="knee">Knee pain</option>
      </select>
      <select value={profile.time} onChange={(event) => setProfile({ ...profile, time: event.target.value })} required>
        <option value="">Workout time</option>
        <option value="15">15 min</option>
        <option value="30">30 min</option>
        <option value="60">60 min</option>
      </select>
      <input placeholder="Food restrictions" value={profile.foodRestrictions} onChange={(event) => setProfile({ ...profile, foodRestrictions: event.target.value })} />
    </div>
  );
}

function HistoryPanel({ plans, activePlan, onSelect, onEdit, onDelete, expanded = false }) {
  return (
    <aside className={expanded ? "history-panel expanded" : "history-panel"}>
      <div className="panel-title">
        <p className="eyebrow">Saved</p>
        <h2>History</h2>
      </div>
      {plans.length === 0 ? (
        <p className="muted">No saved plans yet.</p>
      ) : (
        <div className="history-list">
          {plans.map((plan) => (
            <article key={plan._id} className={activePlan?._id === plan._id ? "history-item active" : "history-item"}>
              <button type="button" onClick={() => onSelect(plan)}>
                <strong>{plan.profile.calories} kcal</strong>
                <span>{plan.profile.goal} | {plan.profile.diet}</span>
                <span>{formatDate(plan.createdAt)}</span>
              </button>
              <div className="history-actions">
                <button type="button" className="ghost-btn" onClick={() => onEdit(plan)}>Edit</button>
                <button type="button" className="delete-btn" onClick={() => onDelete(plan._id)}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}

function ProgressList({ entries }) {
  const first = entries[entries.length - 1];
  const latest = entries[0];
  const delta = first?.weight && latest?.weight ? (latest.weight - first.weight).toFixed(1) : null;

  return (
    <section className="results-panel progress-panel">
      <div className="panel-title">
        <p className="eyebrow">Trend</p>
        <h2>Progress history</h2>
      </div>
      <div className="stat-row">
        <div><span>Entries</span><strong>{entries.length}</strong></div>
        <div><span>Latest weight</span><strong>{latest?.weight ? `${latest.weight} kg` : "-"}</strong></div>
        <div><span>Change</span><strong>{delta ? `${delta} kg` : "-"}</strong></div>
      </div>
      <div className="progress-list">
        {entries.map((entry) => (
          <article className="progress-item" key={entry._id}>
            <strong>{formatDate(entry.date)}</strong>
            <span>{entry.weight || "-"} kg | Waist {entry.waist || "-"} | Chest {entry.chest || "-"}</span>
            {entry.notes && <p>{entry.notes}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}

function PlanView({ plan, onDownload, onCompletion }) {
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
                      <span>{exercise.sets} sets x {exercise.reps} reps, rest {exercise.rest}</span>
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
