import test from "node:test";
import assert from "node:assert/strict";
import * as reading from "./workout-reading.js";

test("history counts only work at planned positions and counts actual warmups and extras", () => {
  const exercises = [
    { id: "row", target_sets: [{}, {}, {}] },
    { id: "added", target_sets: [], status: "completed" },
    { id: "skipped", target_sets: [{}], status: "skipped" },
  ];
  const sets = [
    { session_exercise_id: "row", position: 0, kind: "work" },
    { session_exercise_id: "row", position: 1, kind: "warmup" },
    { session_exercise_id: "row", position: 3, kind: "work" },
    { session_exercise_id: "added", position: 0, kind: "work" },
  ];
  assert.deepEqual(reading.historyPerformance(exercises, sets), {
    performedExercises: 2, recorded: 4, planned: 4, plannedPerformed: 1, warmups: 1, extra: 2,
  });
});

test("archived performance names the saved measurement bases", () => {
  assert.equal(reading.workoutPerformance(8, 95, {}), "8 חזרות ב־95 ק״ג");
  assert.equal(reading.workoutPerformance(10, 92.5, {}, true), "10 ב־92.5 ק״ג");
  assert.equal(reading.workoutPerformance(10, 87.5, {
    load_mode: "assisted", reps_basis: "per_side", weight_basis: "per_hand",
  }), "10 חזרות לכל צד עם 87.5 ק״ג סיוע לכל יד");
});

test("saved reading locations are scoped to the current local day", () => {
  const saved = JSON.stringify({ date: "2026-12-04", tab: "history", detail: { id: "workout" } });
  assert.equal(reading.readWorkoutLocation(saved, "2026-12-04").detail.id, "workout");
  assert.equal(reading.readWorkoutLocation(saved, "2026-12-05").tab, "plan");
  assert.equal(reading.readWorkoutLocation("invalid JSON", "2026-12-04").tab, "plan");
});

const point = (sessionId, templateId, exerciseId, position, mode = "external", basis = "total") => ({
  sessionId, templateId, exerciseId, position, mode, date: "2026-12-03",
  sets: [{ kind: "work", load_kg: mode === "bodyweight" ? null : 25, reps: 5, weight_basis: basis, reps_basis: "total" }],
});

test("default comparison follows newest session order and requires a separate session in the same plan with the same units", () => {
  const recent = [
    point("new", "A", "row", 0), point("new", "A", "press", 1),
    point("other", "B", "row", 0), point("old", "A", "row", 0, "external", "per_hand"),
    point("old", "A", "press", 1), point("older", "A", "row", 0, "external", "per_hand"),
  ];
  assert.equal(reading.defaultStrengthProgress(recent).exerciseId, "press");
  assert.deepEqual(reading.strengthComparison(recent.filter((p) => p.exerciseId === "press")).map((p) => p.sessionId), ["new", "old"]);
  assert.equal(reading.strengthComparison([recent[0], recent[0]]).length, 1);
});

test("best work set ranks external load, less assistance and bodyweight reps independently", () => {
  const sets = [
    { kind: "warmup", load_kg: 99, reps: 99 },
    { kind: "work", load_kg: 25, reps: 5 },
    { kind: "work", load_kg: 25, reps: 6 },
    { kind: "work", load_kg: 20, reps: 10 },
  ];
  assert.equal(reading.bestWorkSet({ mode: "external", sets }), sets[2]);
  assert.equal(reading.bestWorkSet({ mode: "assisted", sets }), sets[3]);
  assert.equal(reading.bestWorkSet({ mode: "bodyweight", sets }), sets[3]);
  assert.equal(reading.bestWorkSet({ mode: "external", sets: sets.slice(0, 1) }), null);
});

test("the default comparison can retain an older compatible pair after units change", () => {
  const recent = [
    point("new", "A", "press", 0, "external", "per_hand"),
    point("second", "A", "press", 0), point("first", "A", "press", 0),
  ];
  const chosen = reading.defaultStrengthProgress(recent);
  assert.equal(chosen.sessionId, "second");
  assert.deepEqual(reading.strengthComparison(recent, chosen.measurement).map((p) => p.sessionId), ["second", "first"]);
  assert.deepEqual(reading.sameMeasurementPoints(recent, chosen.measurement).map((p) => p.sessionId), ["second", "first"]);
});

test("aliases are per occurrence and do not change connector snapshots", async () => {
  const { shapeSessions } = await import("../../supabase/functions/mcp/shape.js");
  const item = { exercise_name: "Row", exercise_id: "x", workout_sets: [] };
  const alias = { ...item, display_name_override: "My Row" };
  assert.equal(reading.exerciseName(alias), "My Row");
  assert.equal(reading.exerciseName(item), "Row");
  const snapshot = shapeSessions([{ workout_session_exercises: [alias] }]);
  assert.equal(snapshot[0].exercises[0].name, "Row");
  assert.equal(JSON.stringify(snapshot).includes("My Row"), false);
  assert.equal(reading.validAlias("  "), false);
  assert.equal(reading.validAlias("Row\n2"), false);
  assert.equal(reading.validAlias("א".repeat(121)), false);
});
