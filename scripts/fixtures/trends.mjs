export const today = "2026-12-05";
export const userId = "10000000-0000-4000-8000-000000000001";
export const uuid = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const food = (eaten_on, protein_g, calories, id = uuid(10000 + Number(eaten_on.slice(5).replace("-", "")))) => ({
  id, user_id: userId, eaten_on, protein_g, calories, entry_kind: "food", name: "אוכל לבדיקה",
  created_at: eaten_on + "T10:00:00Z", source: "manual", meal_type: "lunch",
});
export const nutrition = [
  food("2026-11-29", 120, 1800),
  { ...food("2026-11-30", 0, 0), entry_kind: "water", water_ml: 700 },
  food("2026-12-01", 150, 2100), food("2026-12-02", 0, 70),
  food("2026-12-03", 165, 2200), food("2026-12-04", 80, 900),
];

export const otherUserId = "10000000-0000-4000-8000-000000000002";
export const rowExercise = { id: uuid(101), name: "חתירה באחיזה צרה במכונה", muscle_group: "גב" };
export const legExercise = { id: uuid(102), name: "לחיצת רגליים", muscle_group: "רגליים" };
export const olderExercise = { id: uuid(103), name: "משיכת פולי", muscle_group: "גב" };
export function workout(id, performed_on, kind = "strength", overrides = {}) {
  return { id: uuid(id), user_id: userId, kind, performed_on, template_name: `כוח ${id}`,
    created_at: performed_on + "T10:00:00Z", status: "completed", ...overrides };
}
export function workSet(id, session, exercise, load_kg, reps, overrides = {}) {
  const { id: exercise_id, name: exercise_name, muscle_group } = exercise;
  const session_exercise_id = uuid(Number(session.id.slice(-12)) * 1000 + Number(exercise_id.slice(-12)));
  return {
    id: uuid(id), session_exercise_id, kind: "work", position: 0, reps, load_kg, user_id: session.user_id, ...overrides,
    workout_session_exercises: {
      id: session_exercise_id, session_id: session.id, exercise_id, exercise_name, muscle_group,
      load_mode: "external", weight_basis: "total", reps_basis: "total",
      workout_sessions: { id: session.id, kind: session.kind, status: session.status, performed_on: session.performed_on },
      ...overrides.workout_session_exercises,
    },
  };
}
const earlier = workout(1, "2026-11-29");
const legs = workout(2, "2026-12-01");
const walk = workout(3, "2026-12-02", "walking", { template_name: "הליכון" });
const latest = workout(4, "2026-12-03");
const prior = workout(5, "2026-11-26");
export const sessions = [earlier, legs, walk, latest, prior];
export const workSets = [
  workSet(11, earlier, rowExercise, "95", 8), workSet(12, earlier, rowExercise, "92.5", 8), workSet(13, earlier, rowExercise, "90", 8),
  workSet(14, earlier, rowExercise, "92.5", 15, { kind: "warmup" }),
  workSet(15, legs, legExercise, 110, 10), workSet(16, legs, legExercise, 115, 10),
  workSet(17, latest, rowExercise, 95, 8), workSet(18, latest, rowExercise, 92.5, 10), workSet(19, latest, rowExercise, 87.5, 10),
  workSet(20, prior, olderExercise, 60, 8), workSet(21, prior, olderExercise, 60, 10),
];
