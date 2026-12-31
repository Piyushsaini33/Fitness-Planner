import React from "react";
import ProfileFields from "./ProfileFields.jsx";

export default function PlannerForm({ profile, setProfile, calories, loading, onGenerate, onRegenerate, hasActivePlan }) {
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
      {loading && <p className="muted" role="status">This can take up to 3 minutes.</p>}
    </form>
  );
}
