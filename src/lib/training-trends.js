import { shiftDate, trendWeeks } from "./date.js";
import { sumDecimals } from "./nutrition.js";
import { measurementKey } from "./workout-reading.js";

export function workoutTrendWindow(today) {
  const weeks = trendWeeks(today, 4);
  return { weeks, since: shiftDate(weeks[0].start, -28) };
}

export function trainingTrend(sessions, sets, today) {
  const { weeks: calendar, since } = workoutTrendWindow(today);
  const completed = new Map(sessions.filter(session =>
    session.status === "completed" && session.performed_on >= since && session.performed_on <= today
  ).map(session => [session.id, session]));

  const weeks = calendar.map(({ start, end, isCurrent }) => {
    const counts = { strength: 0, walking: 0, swimming: 0 };
    for (const session of completed.values()) {
      if (session.performed_on >= start && session.performed_on <= end && Object.hasOwn(counts, session.kind)) {
        counts[session.kind]++;
      }
    }
    return { start, end, isCurrent, counts, total: counts.strength + counts.walking + counts.swimming };
  });
  const recorded = completedWorkSets(sets, completed);
  const { insights, hasPair } = comparableGains(recorded, weeks[0].start);
  const hasWork = recorded.some(({ session }) => session.performed_on >= weeks[0].start);
  const insightState = insights.length ? "improved" : hasPair ? "no_gain" : hasWork ? "no_pair" : "no_work";
  return { weeks, insights, insightState };
}


function completedWorkSets(sets, completed) {
  const byId = new Map();
  for (const set of sets) {
    if (set.kind !== "work" || byId.has(set.id)) continue;
    const exercise = set.workout_session_exercises;
    const parent = exercise?.workout_sessions;
    const session = completed.get(exercise?.session_id);
    if (!session || session.kind !== "strength" || parent?.id !== session.id ||
      parent.performed_on !== session.performed_on || parent.status !== session.status || parent.kind !== session.kind) continue;
    byId.set(set.id, { set, exercise, session });
  }
  return [...byId.values()];
}

const newest = (a, b) => b.performed_on.localeCompare(a.performed_on) ||
  b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);

function comparableLoad(raw, mode) {
  if (raw == null) return mode === "bodyweight" ? 0 : null;
  if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) return null;
  const load = Number(raw);
  return Number.isFinite(load) && load >= 0 ? load : null;
}

function comparableGains(recorded, firstDisplayedDate) {
  const exercises = new Map();
  for (const { set, exercise, session } of recorded) {
    const mode = exercise.load_mode;
    const load = comparableLoad(set.load_kg, mode);
    if (load === null || !Number.isInteger(set.reps) || set.reps <= 0) continue;
    if (!["external", "assisted", "bodyweight"].includes(mode)) continue;
    const measurement = measurementKey({ mode }, exercise);
    if (!exercises.has(exercise.exercise_id)) exercises.set(exercise.exercise_id, new Map());
    const sessions = exercises.get(exercise.exercise_id);
    if (!sessions.has(session.id)) sessions.set(session.id, { session, methods: new Map() });
    const { methods } = sessions.get(session.id);
    if (!methods.has(measurement)) methods.set(measurement, []);
    methods.get(measurement).push({
      setId: set.id, sessionId: session.id, sessionExerciseId: set.session_exercise_id,
      date: session.performed_on, template: session.template_name, reps: set.reps,
      loadKg: set.load_kg == null ? null : load, load, name: exercise.exercise_name,
    });
  }
  let hasPair = false;
  const gains = [];
  for (const [exerciseId, sessions] of exercises) {
    const [latest, ...earlier] = [...sessions.values()].sort((a, b) => newest(a.session, b.session));
    if (latest.session.performed_on < firstDisplayedDate) continue;
    const candidates = [];
    for (const [measurement, recentSets] of latest.methods) {
      const previous = earlier.find(bundle => bundle.methods.has(measurement));
      if (!previous) continue;
      hasPair = true;
      const [mode] = JSON.parse(measurement);
      for (const gain of compareSets(previous.methods.get(measurement), recentSets, mode)) {
        candidates.push({ ...gain, measurement, mode });
      }
    }
    const best = candidates.sort(rankGains)[0];
    if (best) gains.push({ ...best, exerciseId, name: best.latest.name, session: latest.session });
  }
  gains.sort((a, b) => b.latest.date.localeCompare(a.latest.date) || b.session.created_at.localeCompare(a.session.created_at) ||
    a.name.localeCompare(b.name, "he") || a.exerciseId.localeCompare(b.exerciseId));
  return { insights: gains.slice(0, 3).map(({ exerciseId, name, measurement, type, delta, previous, latest }) => ({
    exerciseId, name, measurement, type, delta, previous: evidence(previous), latest: evidence(latest),
  })), hasPair };
}

function evidence({ load, name, ...proof }) {
  return proof;
}

function bestBy(sets, key, score) {
  const best = new Map();
  for (const set of sets) {
    const group = set[key];
    const current = best.get(group);
    if (!current || score(set) > score(current) || (score(set) === score(current) && set.setId < current.setId)) {
      best.set(group, set);
    }
  }
  return best;
}

function compareSets(previous, latest, mode) {
  const score = set => mode === "assisted" ? -set.load : set.load;
  const before = bestBy(previous, "load", set => set.reps);
  const after = bestBy(latest, "load", set => set.reps);
  const gains = [];
  for (const [load, recent] of after) {
    const earlier = before.get(load);
    if (earlier && recent.reps > earlier.reps) {
      gains.push({ type: "reps", delta: recent.reps - earlier.reps, previous: earlier, latest: recent });
    }
  }
  if (mode !== "bodyweight") {
    const beforeByReps = bestBy(previous, "reps", score);
    for (const [reps, recent] of bestBy(latest, "reps", score)) {
      const earlier = beforeByReps.get(reps);
      if (earlier && score(recent) > score(earlier)) {
        const delta = sumDecimals([score(recent), -score(earlier)]);
        gains.push({ type: "load", delta, previous: earlier, latest: recent });
      }
    }
  }
  return gains.filter(({ latest }) => !previous.some(set => set.reps >= latest.reps && score(set) >= score(latest)));
}

function rankGains(a, b) {
  return Number(b.type === "reps") - Number(a.type === "reps") || b.delta - a.delta || b.latest.reps - a.latest.reps ||
    (b.mode === "assisted" ? -b.latest.load : b.latest.load) - (a.mode === "assisted" ? -a.latest.load : a.latest.load) ||
    a.previous.setId.localeCompare(b.previous.setId) || a.latest.setId.localeCompare(b.latest.setId);
}
