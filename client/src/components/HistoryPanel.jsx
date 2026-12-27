import React from "react";
import { formatDate } from "../utils/format.js";

export default function HistoryPanel({ plans, activePlan, onSelect, onEdit, onDelete, expanded = false }) {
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
