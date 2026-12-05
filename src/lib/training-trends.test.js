import assert from "node:assert/strict";
import test from "node:test";
import { legExercise, rowExercise, sessions, today, uuid, workout, workSet, workSets } from "../../scripts/fixtures/trends.mjs";
import { trainingTrend } from "./training-trends.js";

test("W1 includes completed activity without sets and groups four calendar weeks", () => {
  const { weeks } = trainingTrend([...sessions, sessions[0]], workSets, today);
  assert.deepEqual(weeks.map(week => week.total), [0, 0, 1, 4]);
  assert.deepEqual(weeks.at(-1).counts, { strength: 3, walking: 1, swimming: 0 });
});

test("weekend activities and same-day sessions count, open/cancelled and future ones do not", () => {
  const extra = [workout(6, "2026-12-05", "swimming"), workout(7, "2026-12-05", "walking"),
    workout(8, "2026-12-04", "strength", { status: "cancelled" }),
    workout(9, "2026-12-04", "strength", { status: "in_progress" }), workout(10, "2026-12-06")];
  const { weeks } = trainingTrend([...sessions, ...extra], [], today);
  assert.deepEqual(weeks.at(-1).counts, { strength: 3, walking: 2, swimming: 1 });
});

test("W1 proves a gain using matching sets beyond the heaviest, across templates", () => {
  const { insights, insightState } = trainingTrend([...sessions].reverse(), [...workSets].reverse(), today);
  assert.equal(insightState, "improved");
  const [gain] = insights;
  assert.equal(insights.length, 1);
  assert.equal(gain.exerciseId, rowExercise.id);
  assert.equal(gain.type, "reps");
  assert.equal(gain.delta, 2);
  assert.equal(gain.previous.setId, uuid(12));
  assert.equal(gain.latest.setId, uuid(18));
  assert.deepEqual([gain.previous.loadKg, gain.latest.loadKg, gain.previous.reps, gain.latest.reps], [92.5, 92.5, 8, 10]);
  assert.notEqual(gain.previous.sessionId, gain.latest.sessionId);
});

function pair(before, after, { exercise = rowExercise, mode = "external", weight = "total", reps = "total" } = {}) {
  const first = workout(41, "2026-11-29");
  const last = workout(42, "2026-12-03");
  const sets = (rows, session, id) => rows.map(([load, repsCount], index) => workSet(id + index, session, exercise, load, repsCount, {
    workout_session_exercises: { load_mode: mode, weight_basis: weight, reps_basis: reps },
  }));
  return { sessions: [first, last], sets: [...sets(before, first, 100), ...sets(after, last, 120)] };
}

test("load gains include higher external weight and lower assistance at the same reps", () => {
  for (const [before, after, mode, delta] of [[40, 42.5, "external", 2.5], [20, 15, "assisted", 5], [5, 0, "assisted", 5], [99.9, 100, "external", 0.1]]) {
    const fixture = pair([[before, 8]], [[after, 8]], { mode });
    const [gain] = trainingTrend(fixture.sessions, fixture.sets, today).insights;
    assert.equal(gain.type, "load");
    assert.equal(gain.delta, delta);
    assert.equal(gain.latest.loadKg, after);
  }
});

test("a previously dominant set blocks a misleading gain from a weaker set", () => {
  const fixture = pair([[40, 8], [45, 12]], [[40, 10]]);
  const result = trainingTrend(fixture.sessions, fixture.sets, today);
  assert.equal(result.insightState, "no_gain");
  assert.deepEqual(result.insights, []);
});

test("bodyweight normalization preserves evidence and weighted repetitions compare only at the same addition", () => {
  const fixture = pair([[null, 8], [12.5, 5]], [[0, 9], [12.5, 8]], { mode: "bodyweight" });
  const { insights } = trainingTrend(fixture.sessions, fixture.sets, today);
  assert.deepEqual([insights[0].type, insights[0].delta, insights[0].latest.loadKg], ["reps", 3, 12.5]);
  const unweighted = pair([[null, 8]], [[0, 9]], { mode: "bodyweight" });
  const { insights: [gain] } = trainingTrend(unweighted.sessions, unweighted.sets, today);
  assert.deepEqual([gain.delta, gain.previous.loadKg, gain.latest.loadKg], [1, null, 0]);
});

test("measurement modes, units and exercise IDs never mix", () => {
  for (const patch of [{ load_mode: "assisted" }, { weight_basis: "per_hand" }, { reps_basis: "per_side" }, { exercise_id: uuid(404) }]) {
    const fixture = pair([[40, 8]], [[40, 10]]);
    Object.assign(fixture.sets[1].workout_session_exercises, patch);
    assert.equal(trainingTrend(fixture.sessions, fixture.sets, today).insightState, "no_pair");
  }
  for (const load of [null, "", -1, Infinity, "bad"]) {
    const fixture = pair([[load, 8]], [[40, 10]]);
    assert.equal(trainingTrend(fixture.sessions, fixture.sets, today).insightState, "no_pair");
  }
});

test("same-day sessions are ordered by time then id; occurrences in one session are merged", () => {
  const first = workout(1, "2026-12-03", "strength", { created_at: "2026-12-03T12:00:00Z" });
  const second = workout(2, "2026-12-03", "strength", { created_at: "2026-12-03T11:00:00Z" });
  const firstSet = workSet(10, first, rowExercise, 90, 10);
  const extraOccurrence = workSet(12, first, rowExercise, 90, 11, { session_exercise_id: uuid(801) });
  assert.equal(trainingTrend([first], [firstSet, extraOccurrence], today).insightState, "no_pair");
  const sets = [firstSet, workSet(11, second, rowExercise, 90, 8), extraOccurrence];
  const [gain] = trainingTrend([first, second], sets, today).insights;
  assert.deepEqual([gain.latest.sessionId, gain.latest.sessionExerciseId, gain.delta], [first.id, uuid(801), 3]);
  second.created_at = first.created_at;
  assert.equal(trainingTrend([first, second], sets, today).insightState, "no_gain");
});

test("an unchanged latest performance supersedes an older gain", () => {
  const fixture = pair([[40, 8]], [[40, 10]]);
  const newest = workout(43, "2026-12-04");
  assert.equal(trainingTrend([...fixture.sessions, newest], [...fixture.sets, workSet(140, newest, rowExercise, 40, 10)], today).insightState, "no_gain");
});

test("earlier evidence is bounded and the three newest gains are deterministic", () => {
  const first = workout(31, "2026-11-07");
  const last = workout(32, "2026-11-08");
  const sets = ["ד", "ג", "ב", "א"].flatMap((name, index) => {
    const exercise = { ...rowExercise, id: uuid(401 + index), name };
    return [workSet(300 + index, first, exercise, 40, 8), workSet(310 + index, last, exercise, 40, 9)];
  });
  assert.deepEqual(trainingTrend([first, last], sets, today).insights.map(insight => insight.name), ["א", "ב", "ג"]);
  first.performed_on = "2026-10-10";
  for (const set of sets) {
    if (set.workout_session_exercises.session_id === first.id) set.workout_session_exercises.workout_sessions.performed_on = first.performed_on;
  }
  assert.equal(trainingTrend([first, last], sets, today).insightState, "no_pair");
  assert.equal(trainingTrend([first, last], [], today).insightState, "no_work");
});

test("multiple latest measurement methods yield one gain, breaking identical-set ties by id", () => {
  const fixture = pair([[40, 8], [40, 8]], [[40, 10], [40, 10]]);
  fixture.sets.push(
    workSet(50, fixture.sessions[0], rowExercise, 20, 8, { workout_session_exercises: { weight_basis: "per_hand" } }),
    workSet(51, fixture.sessions[1], rowExercise, 20, 9, { workout_session_exercises: { weight_basis: "per_hand" } }),
  );
  const original = trainingTrend(fixture.sessions, fixture.sets, today);
  assert.deepEqual(trainingTrend([...fixture.sessions].reverse(), [...fixture.sets].reverse(), today), original);
  assert.deepEqual(original.insights.map(({ previous, latest }) => [previous.setId, latest.setId]), [[uuid(100), uuid(120)]]);
});

test("a changed parent date or invalid repetitions cannot serve as comparison evidence", () => {
  const fixture = pair([[40, 8]], [[40, 10]]);
  fixture.sets[0].workout_session_exercises.workout_sessions.performed_on = "2026-11-28";
  assert.equal(trainingTrend(fixture.sessions, fixture.sets, today).insightState, "no_pair");
  fixture.sets[0].workout_session_exercises.workout_sessions.performed_on = fixture.sessions[0].performed_on;
  fixture.sets[0].reps = 8.5;
  assert.equal(trainingTrend(fixture.sessions, fixture.sets, today).insightState, "no_pair");
});

test("W1 counts recorded work once and uses the historic muscle and exercise names", () => {
  const renamed = { ...rowExercise, name: "חתירה מעודכנת", muscle_group: " גב  " };
  const extra = workSet(99, workout(61, "2026-12-04"), renamed, 20, 4, {
    workout_session_exercises: { status: "pending" },
  });
  const result = trainingTrend([...sessions, workout(61, "2026-12-04")], [...workSets, workSets[0], extra], today);
  assert.deepEqual(result.muscleWeeks["2026-11-29"], [
    { group: "גב", count: 7, previousCount: 2, exercises: [{ exerciseId: rowExercise.id, name: renamed.name, count: 7 }] },
    { group: "רגליים", count: 2, previousCount: 0, exercises: [{ exerciseId: legExercise.id, name: legExercise.name, count: 2 }] },
  ]);
});

test("current partial weeks compare through the same weekday and earlier selections compare seven days", () => {
  const boundary = workout(60, "2026-11-01");
  const sets = [...workSets, workSet(199, boundary, { ...rowExercise, muscle_group: " " }, 20, 4)];
  const { muscleWeeks } = trainingTrend([...sessions, boundary], sets, "2026-12-02");
  assert.equal(muscleWeeks["2026-11-29"].find(group => group.group === "גב").previousCount, 0);
  assert.equal(muscleWeeks["2026-11-29"].find(group => group.group === "גב").count, 3);
  assert.equal(muscleWeeks["2026-11-22"].find(group => group.group === "גב").count, 2);
  assert.deepEqual(muscleWeeks["2026-11-08"], [{ group: "ללא שיוך", count: 0, previousCount: 1, exercises: [] }]);
});
