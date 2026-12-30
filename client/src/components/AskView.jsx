import React, { useState } from "react";

export default function AskView({ api }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setAnswer(null);
    try {
      setAnswer(await api("/assistant/ask", {
        method: "POST",
        body: JSON.stringify({ question })
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="two-column">
      <section className="planner-panel">
        <form className="planner-form" onSubmit={submit}>
          <div className="panel-title">
            <p className="eyebrow">Ask</p>
            <h2>Fitness questions</h2>
          </div>
          <label htmlFor="assistant-question">Question</label>
          <textarea
            id="assistant-question"
            rows="5"
            maxLength="1000"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about general fitness guidance"
            required
          />
          <button type="submit" className="primary-btn" disabled={loading || question.trim().length < 3}>
            {loading ? "Looking it up..." : "Ask"}
          </button>
        </form>
      </section>
      <section className="results-panel info-panel" aria-live="polite">
        {loading ? <p role="status">Searching the available guides...</p> : null}
        {error ? <p className="message error" role="alert">{error}</p> : null}
        {!loading && !error && !answer ? (
          <div className="empty-state"><h2>Ask a question</h2><p>Your answer and its PDF page references will appear here.</p></div>
        ) : null}
        {!loading && answer ? (
          <>
            <h2>Answer</h2>
            <p>{answer.answer}</p>
            {answer.sources?.length ? (
              <section>
                <h3>Sources</h3>
                <ul>
                  {answer.sources.map((source, index) => (
                    <li key={`${source.title}-${source.page}-${index}`}>{source.title} — PDF p. {source.page}</li>
                  ))}
                </ul>
              </section>
            ) : <p className="muted">No source pages were returned.</p>}
          </>
        ) : null}
      </section>
    </main>
  );
}
