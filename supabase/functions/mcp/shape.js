// Pure shaping for the read-only MCP tools. Reuses the app's own nutrition/workout
// math from src/lib so the AI sees the same numbers as the PWA. No Supabase access
// here → testable under `node --test` like the rest of src/lib.
import {
  CALORIE_GOAL, nutritionAverages, nutritionDays, entriesByMeal,
  gramsPerServing, proteinPer100g,
} from "../../../src/lib/nutrition.js";
import { shiftDate } from "../../../src/lib/date.js";
import { progressPoints, workoutVolume } from "../../../src/lib/workout.js";
import { swimPace } from "../../../src/lib/swimming.js";

// ponytail: single user in Israel. The Edge runtime is UTC, so "today" is derived
// from this zone; move it to profile if the user ever logs from elsewhere.
export const TIMEZONE = "Asia/Jerusalem";
export const todayIn = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(d); // YYYY-MM-DD

const round = (n, digits = 1) => Math.round((Number(n) || 0) * 10 ** digits) / 10 ** digits;

// Inclusive list of YYYY-MM-DD dates, oldest first. Throws a user-facing message.
export function dateRange(from, to, maxDays) {
  for (const d of [from, to]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || shiftDate(d, 0) !== d) throw new Error(`Invalid date "${d}", expected YYYY-MM-DD`);
  }
  if (from > to) throw new Error("`from` must be on or before `to`");
  const dates = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) {
    dates.push(d);
    if (dates.length > maxDays) throw new Error(`Range too long: at most ${maxDays} days`);
  }
  return dates;
}

export function shapeProfile(row, today) {
  return {
    name: row?.name || null,
    protein_goal_g: Number(row?.protein_goal_g) > 0 ? Number(row.protein_goal_g) : 160,
    water_goal_ml: Number(row?.water_goal_ml) > 0 ? Number(row.water_goal_ml) : 3000,
    calorie_goal_kcal: CALORIE_GOAL,
    workout_goal_weekly: Number(row?.workout_goal_weekly) > 0 ? Number(row.workout_goal_weekly) : 3,
    today,
    timezone: TIMEZONE,
  };
}

const shapeEntry = (e) => ({
  id: e.id,
  ...(e.food_id && { food_id: e.food_id }),
  entry_version: e.entry_version,
  name: e.name, protein_g: round(e.protein_g), calories: Math.round(Number(e.calories) || 0),
  grams: e.grams == null ? null : round(e.grams), source: e.source,
});

export function shapeNutrition(rows, profile, dates, includeEntries, proteinStreak) {
  const goal = profile.protein_goal_g;
  const dailyRows = includeEntries ? nutritionDays(rows, dates) : rows;
  const averages = nutritionAverages(dailyRows);
  const entriesByDate = new Map();
  if (includeEntries) {
    for (const entry of rows) {
      if (!entriesByDate.has(entry.eaten_on)) entriesByDate.set(entry.eaten_on, []);
      entriesByDate.get(entry.eaten_on).push(entry);
    }
  }
  const days = dailyRows.map((totals) => {
    const day = {
      date: totals.date,
      protein_g: round(totals.protein_g),
      calories: Math.round(totals.calories),
      water_ml: Math.round(totals.water_ml),
      food_entries: Number(totals.food_entries),
      water_entries_count: Number(totals.water_entries_count),
      protein_goal_met: Number(totals.protein_g) >= goal,
    };
    if (includeEntries) {
      const entries = entriesByDate.get(day.date) || [];
      day.water_entries = entries.filter((e) => e.entry_kind === "water").map((e) => ({ id: e.id, water_ml: Number(e.water_ml) }));
      day.meals = entriesByMeal(entries)
        .map((m) => ({ meal: m.type, protein_g: round(m.protein), entries: m.entries.map(shapeEntry) }));
    }
    return day;
  });
  return {
    goals: { protein_g: goal, water_ml: profile.water_goal_ml, calories_kcal: profile.calorie_goal_kcal },
    summary: {
      from: dates[0],
      to: dates.at(-1),
      days: days.length,
      range_days: dates.length,
      food_days: averages.foodDays,
      water_days: averages.waterDays,
      avg_protein_g: round(averages.protein),
      avg_water_ml: round(averages.water),
      avg_calories_per_logged_day: Math.round(averages.calories),
      days_protein_goal_met: days.filter((d) => d.protein_goal_met).length,
      protein_goal_basis: "current_goal",
      protein_streak_ending_to: proteinStreak,
    },
    days,
  };
}

export function shapeFood(f) {
  const grams = gramsPerServing(f.unit);
  const per100 = proteinPer100g(f.protein_g, grams);
  return {
    id: f.id, name: f.name, unit: f.unit, protein_g: round(f.protein_g),
    calories: Math.round(Number(f.calories) || 0), default_qty: Number(f.default_qty),
    protein_per_100g: per100 == null ? null : round(per100),
  };
}

const byPosition = (a, b) => a.position - b.position;

const shapeSet = (s) => ({ id: s.id, revision: s.revision, position: s.position, kind: s.kind, load_kg: s.load_kg == null ? null : Number(s.load_kg), reps: s.reps, note: s.note || undefined });

export function shapePlan(templates) {
  return templates.map((t) => ({
    id: t.id, revision: t.revision, name: t.name, preferred_day: t.preferred_day, kind: t.kind || "strength",
    exercises: [...t.workout_template_exercises].sort(byPosition).map((te) => ({
      exercise_id: te.exercise_id,
      name: te.training_exercises?.name,
      muscle_group: te.training_exercises?.muscle_group,
      load_mode: te.training_exercises?.load_mode,
      weight_basis: te.training_exercises?.weight_basis,
      reps_basis: te.training_exercises?.reps_basis,
      target_sets: te.target_sets,
      rest_seconds: te.rest_seconds,
      notes: te.notes || te.training_exercises?.notes || undefined,
    })),
  }));
}

export function shapeSessions(sessions) {
  return sessions.map((s) => ({
    id: s.id, revision: s.revision, template_id: s.template_id, performed_on: s.performed_on, workout: s.template_name, status: s.status,
    partial: s.partial, notes: s.notes || undefined, kind: s.kind || "strength",
    ...(s.kind === "swimming" && { swim: { ...s.workout_swim_details, pace_per_100m: swimPace(s.workout_swim_details) } }),
    ...(s.kind === "walking" && { walk: s.workout_walk_details }),
    exercises: [...s.workout_session_exercises].sort(byPosition).map((se) => {
      const sets = [...se.workout_sets].sort(byPosition);
      return {
        id: se.id, revision: se.revision, position: se.position, exercise_id: se.exercise_id, name: se.exercise_name, muscle_group: se.muscle_group,
        load_mode: se.load_mode, weight_basis: se.weight_basis, reps_basis: se.reps_basis,
        status: se.status, target_sets: se.target_sets,
        volume_kg: workoutVolume(sets, se.load_mode),
        sets: sets.map(shapeSet),
      };
    }),
  }));
}

export function shapeProgress(rows) {
  const progressSet = (set) => shapeSet({ ...set, id: set.set_id, position: set.set_position });
  return progressPoints(rows).map((p) => ({
    session_id: p.sessionId, session_exercise_id: p.sets[0].session_exercise_id, template_id: p.sets[0].template_id,
    weight_basis: p.sets[0].weight_basis, reps_basis: p.sets[0].reps_basis,
    load_unit: p.mode === "assisted" ? "kg_assistance" : "kg",
    volume_unit: p.mode === "external" ? "reported_kg_times_reps" : null,
    date: p.date, workout: p.template, load_mode: p.mode, volume_kg: p.volume,
    heaviest: p.heaviest && progressSet(p.heaviest),
    sets: p.sets.map(progressSet),
  }));
}
