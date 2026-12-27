import React from "react";

export default function ProfileFields({ profile, setProfile }) {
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
