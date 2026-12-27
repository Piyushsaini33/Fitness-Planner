import React, { useState } from "react";
import { createApiClient } from "../api/client.js";

const api = createApiClient(() => null);

export default function ResetPasswordView() {
  const token = new URLSearchParams(window.location.search).get("token");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(
    token ? "" : "This password reset link is invalid or expired. Request a new one."
  );
  const [error, setError] = useState(!token);
  const [completed, setCompleted] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!token) {
      setError(true);
      setMessage("This password reset link is invalid or expired. Request a new one.");
      return;
    }

    setLoading(true);
    setMessage("");
    setError(false);

    try {
      await api("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, password })
      });
      setPassword("");
      setCompleted(true);
      setMessage("Your password has been reset. You can now log in.");
    } catch (requestError) {
      setError(true);
      setMessage(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="reset-page">
      <form className="auth-card reset-card" onSubmit={handleSubmit}>
        <div className="panel-title">
          <p className="eyebrow">Account security</p>
          <h2>Reset password</h2>
        </div>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            minLength="6"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {message && <p className={error ? "message error" : "message"} role="status">{message}</p>}
        {completed ? (
          <a href="/" className="primary-btn reset-login-link">Return to login</a>
        ) : (
          <button type="submit" className="primary-btn" disabled={loading || !token}>
            {loading ? "Please wait..." : "Reset password"}
          </button>
        )}
      </form>
    </main>
  );
}
