import test from "node:test";
import assert from "node:assert/strict";
import { parseSet, workoutVolume, progressPoints, bestAtLoad, groupExercisesByMuscle, targetSetProgress, targetReps, workoutLoadLabel, confirmsWorkoutSet } from "./workout.js";

test("set confirmation requires matching payload and a committed revision", () => {
  const values = { id: "set", session_exercise_id: "exercise", position: 0, kind: "work", load_kg: 12.5, reps: 8, note: "" };
  const row = { ...values, load_kg: "12.5", note: null, revision: 1 };
  assert.equal(confirmsWorkoutSet(row, values, 0), true);
  assert.equal(confirmsWorkoutSet(row, values, 1), false);
  assert.equal(confirmsWorkoutSet({ ...row, revision: 2 }, values, 1), true);
  assert.equal(confirmsWorkoutSet({ ...row, revision: 3 }, values, 1), false);
  assert.equal(confirmsWorkoutSet({ ...row, id: "another-set" }, values, 0), false);
  assert.equal(confirmsWorkoutSet({ ...row, position: 1 }, values, 0), false);
  assert.equal(confirmsWorkoutSet({ ...row, reps: 9 }, values, 0), false);
  assert.equal(confirmsWorkoutSet(null, values, 0), false);
});

test("set instructions distinguish fixed reps, ranges, bodyweight and missing loads", () => {
  assert.deepEqual([
    { load_kg: 87.5, reps_min: 8, reps_max: 8 },
    { load_kg: 85, reps_min: 9, reps_max: 9 },
    { load_kg: 80, reps_min: 8, reps_max: 8 },
  ].map((target) => [workoutLoadLabel(target.load_kg, "external"), targetReps(target)]), [["87.5", "8"], ["85", "9"], ["80", "8"]]);
  assert.equal(targetReps({ reps_min: 8, reps_max: 12 }), "8–12");
  assert.equal(targetReps(null), "—");
  assert.equal(workoutLoadLabel(null, "external"), "לא הוגדר");
  assert.equal(workoutLoadLabel(null, "assisted"), "לא הוגדר");
  assert.equal(workoutLoadLabel(null, "bodyweight"), "משקל גוף");
  assert.equal(workoutLoadLabel(0, "external"), "0");
});

test("keeps decimal loads and separate set reps; excludes warmups", () => {
  const sets = [
    { kind: "work", load_kg: 20, reps: 10 },
    { kind: "work", load_kg: 17.5, reps: 9 },
    { kind: "work", load_kg: 15, reps: 6 },
    { kind: "warmup", load_kg: 10, reps: 10 },
  ];
  assert.deepEqual(parseSet("23.75", "4", "external"), { load_kg: 23.75, reps: 4 });
  assert.deepEqual(parseSet("", "8", "bodyweight"), { load_kg: null, reps: 8 });
  assert.equal(parseSet("", "8", "external"), null);
  assert.equal(parseSet("20", "", "external"), null);
  assert.equal(workoutVolume(sets, "external"), 447.5);
  assert.equal(workoutVolume(sets, "assisted"), null);
  const points = progressPoints(sets.map((set, index) => ({ ...set, session_id: "one", session_exercise_id: "entry", performed_on: "2026-09-30", template_name: "A", load_mode: "external", set_id: String(index) })));
  assert.equal(points[0].heaviest.load_kg, 20);
  assert.equal(points[0].heaviest.reps, 10);
  assert.equal(points[0].volume, 447.5);
  assert.equal(bestAtLoad(points, 20).reps, 10);
  assert.equal(bestAtLoad(points, 17.5).reps, 9);
});

test("muscle groups preserve first appearance, exercise order and item identity", () => {
  const items = [
    { id: "back-1", muscle_group: " גב " },
    { id: "chest", muscle_group: "חזה" },
    { id: "back-2", muscle_group: "גב" },
    { id: "missing", muscle_group: " " },
    { id: "archived" },
  ];
  const groups = groupExercisesByMuscle(items);
  assert.deepEqual(groups.map((group) => group.name), ["גב", "חזה", "ללא קבוצת שרירים"]);
  assert.deepEqual(groups.map((group) => group.items.map((item) => item.id)), [["back-1", "back-2"], ["chest"], ["missing", "archived"]]);
  assert.equal(groups[0].items[0], items[0]);
  assert.deepEqual(groupExercisesByMuscle([]), []);
  assert.deepEqual(groupExercisesByMuscle([{ id: "template-item" }], () => "כתפיים").map((group) => group.name), ["כתפיים"]);
});

test("target progress counts saved target positions once, excluding extras and skips", () => {
  const exercises = [
    { id: "one", target_sets: [{}, {}], status: "pending" },
    { id: "skip", target_sets: [{}, {}], status: "skipped" },
    { id: "empty", target_sets: [], status: "pending" },
  ];
  const sets = [
    { session_exercise_id: "one", position: 0 },
    { session_exercise_id: "one", position: 0 },
    { session_exercise_id: "one", position: 2 },
    { session_exercise_id: "skip", position: 0 },
    { session_exercise_id: "skip", position: 1 },
    { session_exercise_id: "empty", position: 0 },
    { session_exercise_id: "unrelated", position: 0 },
  ];
  assert.deepEqual(targetSetProgress(exercises, sets), { saved: 2, total: 5, skipped: 1 });
  assert.deepEqual(targetSetProgress(exercises.map((item) => ({ ...item, status: "pending" })), [...sets, { session_exercise_id: "one", position: 1 }]), { saved: 5, total: 5, skipped: 0 });
  assert.deepEqual(targetSetProgress(exercises, []), { saved: 0, total: 5, skipped: 1 });
  assert.deepEqual(targetSetProgress([], sets), { saved: 0, total: 0, skipped: 0 });
});

test("resume uses the newest compatible draft, including extra sets, then follows session order", async () => {
  const { workoutFocus } = await import("./workout.js");
  const exercises = ["chest", "back", "fly"].map((id, position) => ({ id, position, target_sets: [{}] }));
  const sets = [{ session_exercise_id: "chest", position: 0, revision: 2 }];
  const drafts = [{ exerciseId: "chest", position: 0, baseRevision: 1, updated: 3 },
    { exerciseId: "fly", position: 1, baseRevision: 0 }];
  assert.deepEqual(workoutFocus(exercises, sets, drafts), { exerciseId: "fly", position: 1 });
  assert.deepEqual(workoutFocus(exercises, sets, drafts.slice(0, 1)), { exerciseId: "back", position: 0 });
});

test("partial finish counts saved targets on skipped exercises and excludes extra sets", async () => {
  const { finishCounts } = await import("./workout.js");
  assert.deepEqual(finishCounts([{id:"a", target_sets:[{},{}], status:"skipped"}, {id:"b", target_sets:[{}]}],
    [{session_exercise_id:"a", position:0}, {session_exercise_id:"a", position:2}]), {saved:1, skipped:1, remaining:1, total:3});
});

import { setOutcome } from "./workout.js";
test("missing set after timeout is uncertain, while replacement, move and deletion conflict", () => {
  const v = { id: "a", position: 0, session_exercise_id: "i", load_kg: 0, reps: 8, kind: "work" };
  const row = { ...v, revision: 2 };
  assert.equal(setOutcome(v, 0, [], false), "unknown");
  assert.equal(setOutcome(v, 0, [], true), "failed");
  assert.equal(setOutcome(v, 1, [], false), "conflict");
  assert.equal(setOutcome(v, 1, [row]), "saved");
  assert.equal(setOutcome(v, 0, [{ ...row, id: "b" }]), "conflict");
  assert.equal(setOutcome(v, 1, [{ ...row, position: 2 }]), "conflict");
  assert.equal(setOutcome(v, 2, [row]), "unknown");
});

import { nextTarget, sessionLocation } from "./workout.js";
test("advance within one occurrence then wrap, summarize, and restore legacy positions", () => {
  const item = { id: "seven", target_sets: [{},{},{}] };
  const rows = [{ session_exercise_id: "seven", position: 1 }];
  assert.equal(nextTarget(item, rows, 1), 2);
  rows.push({ ...rows[0], position: 2 });
  assert.equal(nextTarget(item, rows, 2), 0);
  rows.push({ ...rows[0], position: 0 });
  assert.equal(nextTarget(item, rows, 0), null);
  assert.equal(sessionLocation([item], { exerciseId: "seven", position: 1 }).position, 1);
  assert.equal(sessionLocation([item], { exerciseId: "seven", position: -1 }).view, "list");
  assert.equal(sessionLocation([item], { exerciseId: "gone", position: 0 }).view, "list");
});

import { setSlots } from "./workout.js";
test("selector merges warmups, extra drafts and the selected empty slot without extending targets", () => {
  const item = { id: "i", target_sets: [{},{},{}] };
  const sets = [0,1,3].map(position => ({ position, session_exercise_id: "i", kind: position === 1 ? "warmup" : "work" }));
  const drafts = [{ exerciseId: "i", position: 2 }, { exerciseId: "i", position: 0 }];
  const result = setSlots(item, sets, drafts, 4);
  assert.deepEqual(result.slots.map(s => s.position), [0,1,2,3,4]);
  assert.equal(result.slots[1].label, "חימום · נשמר");
  assert.equal(result.extra, 4);
  assert.equal(result.counts.saved, 2);
  assert.equal(setSlots({ ...item, status: "skipped" }, sets, drafts).counts.skipped, 1);
  assert.equal(setSlots({ ...item, target_sets: [] }, [], [], 0).extra, 0);
});
