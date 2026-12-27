import React from "react";
import { formatDate } from "../utils/format.js";

export default function ProgressList({ entries }) {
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
