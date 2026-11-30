import test from "node:test";
import assert from "node:assert/strict";
import { dateRange, shapeNutrition, shapeProfile, shapeProgress, shapeSessions, todayIn } from "./shape.js";

test("swimming reads expose swim metrics and preserve unknown distance without strength volume", () => {
  const [session] = shapeSessions([{ id: "swim", kind: "swimming", workout_swim_details: { duration_seconds: 2100, distance_m: 1250, stroke: "freestyle", pool_length_m: 25, length_count: 50 }, workout_session_exercises: [] }]);
  assert.equal(session.kind, "swimming");
  assert.equal(session.swim.distance_m, 1250);
  assert.equal(session.swim.pace_per_100m, "2:48");
  assert.deepEqual(session.exercises, []);
  const [unknown] = shapeSessions([{ kind: "swimming", workout_swim_details: { duration_seconds: 900, distance_m: null }, workout_session_exercises: [] }]);
  assert.equal(unknown.swim.pace_per_100m, null);
});

test("dateRange is inclusive and rejects bad input", () => {
  assert.deepEqual(dateRange("2026-02-27", "2026-03-01", 31), ["2026-02-27", "2026-02-28", "2026-03-01"]);
  assert.throws(() => dateRange("2026-03-02", "2026-03-01", 31), /on or before/);
  assert.throws(() => dateRange("2026-01-01", "2026-12-31", 92), /at most 92/);
  assert.throws(() => dateRange("2026-02-30", "2026-03-01", 31), /Invalid date/);
  assert.throws(() => dateRange("21/10/2026", "2026-10-21", 31), /Invalid date/);
});

test("todayIn uses Israel time, not UTC", () => {
  assert.equal(todayIn(new Date("2026-10-20T22:30:00Z")), "2026-10-21");
});

test("shapeProfile tolerates a missing profile row", () => {
  const p = shapeProfile(null, "2026-10-21");
  assert.equal(p.protein_goal_g, 160);
  assert.equal(p.water_goal_ml, 3000);
  assert.equal(p.workout_goal_weekly, 3);
});

test("shapeNutrition: water is not protein, empty days are zero, streak ends at `to`", () => {
  const profile = shapeProfile({ protein_goal_g: 100 }, "2026-10-21");
  const entries = [
    { eaten_on: "2026-10-19", protein_g: 120, calories: 1800, meal_type: "lunch", source: "saved", name: "עוף" },
    { eaten_on: "2026-10-21", protein_g: 100, calories: 1500, meal_type: "dinner", source: "manual", name: "ביצים" },
    { eaten_on: "2026-10-21", protein_g: 0, calories: 0, entry_kind: "water", water_ml: 500 },
  ];
  const out = shapeNutrition(entries, profile, ["2026-10-19", "2026-10-20", "2026-10-21"], true, 1);
  assert.deepEqual(out.days.map((d) => d.protein_g), [120, 0, 100]);
  assert.equal(out.days[2].water_ml, 500);
  assert.equal(out.days[2].food_entries, 1);
  assert.equal(out.days[1].meals.length, 0);
  assert.equal(out.days[2].meals[0].meal, "dinner");
  assert.equal(out.summary.days_protein_goal_met, 2);
  assert.equal(out.summary.protein_streak_ending_to, 1);
  assert.equal(out.summary.avg_calories_per_logged_day, 1650);
});

test("shapeSessions orders exercises and sets by position", () => {
  const [s] = shapeSessions([{
    id: "s", performed_on: "2026-10-20", template_name: "A", status: "completed", partial: false,
    workout_session_exercises: [
      { position: 1, exercise_name: "second", load_mode: "external", workout_sets: [] },
      { position: 0, exercise_name: "first", load_mode: "external", workout_sets: [
        { position: 1, kind: "work", load_kg: 20, reps: 8 },
        { position: 0, kind: "work", load_kg: 20, reps: 10 },
      ] },
    ],
  }]);
  assert.deepEqual(s.exercises.map((e) => e.name), ["first", "second"]);
  assert.deepEqual(s.exercises[0].sets.map((x) => x.reps), [10, 8]);
  assert.equal(s.exercises[0].volume_kg, 360);
});

test("workout readback preserves IDs, revisions and nullable loads for safe correction", () => {
  const [s] = shapeSessions([{ id: "session", revision: 4, template_id: "template", performed_on: "2026-10-24",
    workout_session_exercises: [{ id: "occurrence", exercise_id: "exercise", revision: 3, position: 0,
      load_mode: "bodyweight", workout_sets: [{ id: "set", revision: 2, position: 0, reps: 8, load_kg: null, kind: "work" }] }] }]);
  assert.equal(s.revision, 4);
  assert.equal(s.template_id, "template");
  assert.equal(s.exercises[0].id, "occurrence");
  assert.equal(s.exercises[0].revision, 3);
  assert.deepEqual(s.exercises[0].sets[0], { id: "set", revision: 2, position: 0, reps: 8, load_kg: null, kind: "work", note: undefined });
});

test("nutrition preserves the SQL streak even when it extends before the requested dates", () => {
  const out = shapeNutrition([], shapeProfile(null, "2026-10-25"), ["2026-10-24"], false, 40);
  assert.equal(out.summary.protein_streak_ending_to, 40);
  assert.equal(out.summary.protein_goal_basis, "current_goal");
});

test("exercise progress preserves set identities and measurement bases for work and assistance", () => {
  const common = { session_id: "session", session_exercise_id: "occurrence", performed_on: "2026-10-24",
    template_id: "template", template_name: "A", load_mode: "external", weight_basis: "per_hand", reps_basis: "per_side" };
  const rows = [
    { ...common, set_id: "warm", set_position: 0, kind: "warmup", load_kg: 30, reps: 3 },
    { ...common, set_id: "work", set_position: 1, kind: "work", load_kg: 20, reps: 8 },
    { ...common, session_exercise_id: "assisted", set_id: "assist", set_position: 0, kind: "work", load_mode: "assisted", load_kg: 25, reps: 8 },
  ];
  const [external, assisted] = shapeProgress(rows);
  assert.deepEqual([external.session_id, external.session_exercise_id, external.template_id, external.weight_basis, external.reps_basis],
    ["session", "occurrence", "template", "per_hand", "per_side"]);
  assert.deepEqual(external.sets.map(({ id, position }) => [id, position]), [["warm", 0], ["work", 1]]);
  assert.deepEqual(external.heaviest, external.sets[1]);
  assert.equal(external.volume_kg, 160);
  assert.equal(external.volume_unit, "reported_kg_times_reps");
  assert.equal(assisted.load_unit, "kg_assistance");
  assert.equal(assisted.volume_kg, null);
});

test("nutrition uses the whole range for protein and water and food days for calories", () => {
  const dates = dateRange("2026-10-21", "2026-10-24", 4);
  const profile = shapeProfile(null, "2026-10-25");
  const entries = [
    { eaten_on: dates[0], protein_g: 40, calories: 350, food_id: "food-id", source: "saved" },
    { eaten_on: dates[1], protein_g: 60, calories: 850 },
    { eaten_on: dates[2], entry_kind: "water", water_ml: 800 },
  ];
  const detailed = shapeNutrition(entries, profile, dates, true, 0);
  assert.deepEqual([
    detailed.summary.range_days, detailed.summary.food_days, detailed.summary.water_days,
    detailed.summary.avg_protein_g, detailed.summary.avg_water_ml, detailed.summary.avg_calories_per_logged_day,
  ], [4, 2, 1, 25, 200, 600]);
  assert.equal(detailed.days[0].meals[0].entries[0].food_id, "food-id");
  assert.equal(detailed.days[2].water_entries_count, 1);
  const dailyRows = [
    { date: dates[0], protein_g: 40, calories: 350, food_entries: 1, water_entries_count: 0, water_ml: 0 },
    { date: dates[1], protein_g: 60, calories: 850, food_entries: 1, water_entries_count: 0, water_ml: 0 },
    { date: dates[2], protein_g: 0, calories: 0, food_entries: 0, water_entries_count: 1, water_ml: 800 },
    { date: dates[3], protein_g: 0, calories: 0, food_entries: 0, water_entries_count: 0, water_ml: 0 },
  ];
  const summarized = shapeNutrition(dailyRows, profile, dates, false, 0);
  assert.deepEqual(summarized.summary, detailed.summary);
  const empty = shapeNutrition(dailyRows.slice(2), profile, dates.slice(2), false, 0);
  assert.equal(empty.summary.food_days, 0);
  assert.equal(empty.summary.avg_calories_per_logged_day, 0);
});

test("nutrition averages use raw daily values before rounding", () => {
  const dates = dateRange("2026-10-21", "2026-10-24", 4);
  const entries = dates.map((eaten_on, i) => ({ eaten_on, protein_g: i ? 0.04 : 0.14, calories: 0 }));
  const result = shapeNutrition(entries, shapeProfile(null, dates.at(-1)), dates, true, 0);
  assert.deepEqual(result.days.map(day => day.protein_g), [0.1, 0, 0, 0]);
  assert.equal(result.summary.avg_protein_g, 0.1);
});

test("detailed food rows reach the same goal as exact SQL totals at the decimal boundary", () => {
  const date = "2026-10-24";
  const profile = shapeProfile(null, date);
  const details = shapeNutrition([68.6, 59.8, 31.6].map(protein_g => ({ eaten_on: date, protein_g })), profile, [date], true, 1);
  assert.equal(details.days[0].protein_goal_met, true);
  assert.equal(details.summary.days_protein_goal_met, 1);
});

test("detailed nutrition preserves the exact entry version and unknown grams for deletion review", () => {
  const date = "2026-11-30";
  const version = "ab".repeat(32);
  const profile = shapeProfile(null, date);
  const [day] = shapeNutrition([
    { id: "entry-id", food_id: "catalog-id", eaten_on: date, meal_type: "lunch", name: "עוף",
      protein_g: 68.24, calories: 363.1, grams: null, source: "saved", entry_version: version },
  ], profile, [date], true, 0).days;
  assert.deepEqual(day.meals[0].entries[0], {
    id: "entry-id", food_id: "catalog-id", name: "עוף", protein_g: 68.2, calories: 363,
    grams: null, source: "saved", entry_version: version,
  });
});
