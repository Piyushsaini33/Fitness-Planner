import React, { useEffect, useMemo, useState } from "react";
import { createApiClient } from "./api/client.js";
import AskView from "./components/AskView.jsx";
import CoachView from "./components/CoachView.jsx";
import AuthView from "./components/AuthView.jsx";
import HistoryPanel from "./components/HistoryPanel.jsx";
import PlannerForm from "./components/PlannerForm.jsx";
import PlanView from "./components/PlanView.jsx";
import ProfileFields from "./components/ProfileFields.jsx";
import ProgressList from "./components/ProgressList.jsx";
import ResetPasswordView from "./components/ResetPasswordView.jsx";
import { calculateCalories, cleanProfile, initialProfile } from "./utils/profile.js";

const isResetRoute = window.location.pathname === "/reset-password";

const initialProgress = {
  date: new Date().toISOString().slice(0, 10),
  weight: "",
  waist: "",
  chest: "",
  notes: ""
};

export default function App() {
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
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

  const api = useMemo(() => createApiClient(() => auth?.token), [auth?.token]);
  const calories = useMemo(() => {
    const ready = profile.age && profile.gender && profile.height && profile.weight && profile.activity && profile.goal;
    return ready ? calculateCalories(profile) : null;
  }, [profile]);

  useEffect(() => {
    if (isResetRoute || !auth?.token) return;
    const savedProfile = auth.user?.profile || {};
    setProfile({ ...initialProfile, ...savedProfile });
    fetchPlans();
    fetchProgress();
  }, [auth?.token]);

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
        setMessage(data.message);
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
      setAuthForm({ name: "", email: "", password: "" });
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
      saveAuth({ ...auth, user: data.user });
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
      const data = await api("/plans/generate", {
        method: "POST",
        body: JSON.stringify(cleanProfile(profile))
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
      const data = await api(`/plans/${activePlan._id}/regenerate`, {
        method: "POST",
        body: JSON.stringify(cleanProfile(profile))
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
      {!isResetRoute && (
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
      )}

      {isResetRoute ? (
        <ResetPasswordView />
      ) : !auth ? (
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
            {["planner", "profile", "progress", "history", "ask", "coach"].map((tab) => (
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

          {activeTab === "ask" && <AskView api={api} />}
          {activeTab === "coach" && <CoachView api={api} />}
        </>
      )}
    </div>
  );
}
