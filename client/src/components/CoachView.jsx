import React, { useEffect, useState } from "react";

export default function CoachView({ api }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api("/coach")
      .then((data) => { if (active) setResult(data); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api]);

  if (loading) {
    return <main className="results-panel info-panel"><p role="status">Loading your coaching summary...</p></main>;
  }
  if (error) {
    return <main className="results-panel info-panel"><p className="message error" role="alert">{error}</p></main>;
  }

  const metrics = result?.metrics || {};
  const hasData = metrics.completionRatePercent != null || metrics.weightMeasurements > 0 || metrics.waistMeasurements > 0;
  if (!hasData) {
    return (
      <main className="results-panel empty-state">
        <h2>Nothing to summarize yet</h2>
        <p>{result?.explanation || "Add workout completion or progress measurements to get a coaching summary."}</p>
      </main>
    );
  }

  return (
    <main className="two-column">
      <section className="results-panel info-panel">
        <p className="eyebrow">Coach</p>
        <h2>Your progress</h2>
        <div className="stat-row">
          <div><span>Workout completion</span><strong>{metrics.completionRatePercent == null ? "—" : `${metrics.completionRatePercent}%`}</strong></div>
          <div><span>Weight change</span><strong>{metrics.weightChangeKg == null ? "—" : `${metrics.weightChangeKg} kg`}</strong></div>
          <div><span>Waist change</span><strong>{metrics.waistChangeCm == null ? "—" : `${metrics.waistChangeCm} cm`}</strong></div>
        </div>
        <h3>Summary</h3>
        <p>{result.explanation}</p>
      </section>
      <section className="results-panel info-panel">
        <h2>Suggestions</h2>
        {result.suggestions?.length ? (
          <ul>
            {result.suggestions.map((suggestion, index) => (
              <li key={`${suggestion.text}-${index}`}>
                {suggestion.text}
                {suggestion.source ? <span className="muted"> — {suggestion.source.title}, PDF p. {suggestion.source.page}</span> : null}
              </li>
            ))}
          </ul>
        ) : <p className="muted">No sourced suggestions are available yet.</p>}
      </section>
    </main>
  );
}
