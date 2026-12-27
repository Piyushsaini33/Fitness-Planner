export const initialProfile = {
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

export function calculateCalories(profile) {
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

export function cleanProfile(profile) {
  return {
    ...profile,
    age: profile.age ? Number(profile.age) : "",
    height: profile.height ? Number(profile.height) : "",
    weight: profile.weight ? Number(profile.weight) : "",
    activity: profile.activity ? Number(profile.activity) : "",
    calories: calculateCalories(profile)
  };
}
