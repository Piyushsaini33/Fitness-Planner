import React from "react";

export default function AuthView({ authMode, setAuthMode, authForm, setAuthForm, handleAuth, loading, message }) {
  return (
    <main className="auth-layout">
      <section className="intro-panel">
        <p className="eyebrow">Personal plans, saved properly</p>
        <h2>Log in to generate workout and meal plans that stay with your account.</h2>
        <p>Track profile defaults, progress entries, saved plans, and workout completion.</p>
      </section>

      <form className="auth-card" onSubmit={handleAuth}>
        <div className="tabs auth-tabs" role="tablist" aria-label="Authentication mode">
          {["login", "register", "forgot"].map((mode) => (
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

        <label>
          Email
          <input type="email" value={authForm.email} onChange={(event) => setAuthForm({ ...authForm, email: event.target.value })} required />
        </label>

        {authMode !== "forgot" && (
          <label>
            Password
            <input type="password" minLength="6" value={authForm.password} onChange={(event) => setAuthForm({ ...authForm, password: event.target.value })} required />
          </label>
        )}

        {message && <p className="message error">{message}</p>}
        <button type="submit" className="primary-btn" disabled={loading}>
          {loading ? "Please wait..." : authMode === "login" ? "Login" : authMode === "register" ? "Create account" : "Send reset email"}
        </button>
      </form>
    </main>
  );
}
