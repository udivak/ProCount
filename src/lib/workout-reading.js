export function historyPerformance(exercises, sets) {
  const targetsByExercise = new Map(exercises.map((exercise) => [exercise.id, exercise.target_sets.length]));
  const performed = new Set();
  let plannedPerformed = 0;
  let warmups = 0;
  let extra = 0;
  for (const set of sets) {
    performed.add(set.session_exercise_id);
    if (set.kind === "warmup") warmups++;
    else if (set.position < targetsByExercise.get(set.session_exercise_id)) plannedPerformed++;
    else extra++;
  }
  return {
    performedExercises: performed.size, recorded: sets.length,
    planned: exercises.reduce((total, exercise) => total + exercise.target_sets.length, 0),
    plannedPerformed, warmups, extra,
  };
}

export function workoutPerformance(reps, load, exercise, compact = false) {
  const perSide = exercise.reps_basis === "per_side";
  const repetitions = compact && !perSide ? String(reps) : `${reps} חזרות${perSide ? " לכל צד" : ""}`;
  if (load == null) return exercise.load_mode === "bodyweight" ? `${repetitions} במשקל גוף` : repetitions;
  const assisted = exercise.load_mode === "assisted";
  return `${repetitions}${assisted ? " עם " : " ב־"}${Number(load)} ק״ג${assisted ? " סיוע" : ""}${exercise.weight_basis === "per_hand" ? " לכל יד" : ""}`;
}

export function readWorkoutLocation(raw, date) {
  try {
    const saved = JSON.parse(raw);
    if (saved?.date === date && ["plan", "history", "progress"].includes(saved.tab)) return saved;
  } catch {
    // A malformed browser preference can be replaced the next time we save.
  }
  return { date, tab: "plan" };
}

export function bestWorkSet({ mode, sets }) {
  return sets.filter((set) => set.kind === "work" && (mode === "bodyweight" || set.load_kg != null))
    .reduce((best, set) => {
      if (!best) return set;
      const difference = mode === "bodyweight" ? 0 : Number(set.load_kg) - Number(best.load_kg);
      if (difference) return (mode === "assisted" ? difference < 0 : difference > 0) ? set : best;
      return set.reps > best.reps ? set : best;
    }, null);
}

export function measurementKey(point, set) {
  return JSON.stringify([point.mode, set.weight_basis, set.reps_basis]);
}

export function sameMeasurementPoints(points, measurement) {
  const performed = points.map((point) => {
    const best = bestWorkSet(point);
    return best && { ...point, best, measurement: measurementKey(point, best) };
  }).filter(Boolean);
  const key = measurement ?? performed[0]?.measurement;
  return performed.filter((point) => point.measurement === key);
}

export function strengthComparison(points, measurement) {
  const [latest, ...earlier] = sameMeasurementPoints(points, measurement);
  if (!latest) return [];
  const previous = earlier.find((point) => point.sessionId !== latest.sessionId);
  return previous ? [latest, previous] : [latest];
}

export function defaultStrengthProgress(points) {
  const earlierSessions = new Map();
  let first = null;
  let comparison = null;
  // Traverse backwards so each candidate can check for a separate, older session.
  for (let index = points.length - 1; index >= 0; index--) {
    const point = points[index];
    const best = bestWorkSet(point);
    if (!best) continue;
    const measurement = measurementKey(point, best);
    first = { ...point, measurement };
    const key = JSON.stringify([point.exerciseId, point.templateId, measurement]);
    const earlierSession = earlierSessions.get(key);
    if (earlierSession && earlierSession !== point.sessionId) comparison = first;
    if (!earlierSession) earlierSessions.set(key, point.sessionId);
  }
  return comparison || first;
}

export const exerciseName = item => item.display_name_override || item.exercise_name;

export function validAlias(name) {
  return !!name.trim() && [...name.trim()].length <= 120 && !/[\p{Cc}\u2028\u2029]/u.test(name);
}
