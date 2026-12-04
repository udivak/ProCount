import test from "node:test";
import assert from "node:assert/strict";
import { confirmsWalkSave, validateWalk, walkMetrics, walkPace, walkSummary, walkTitle } from "./walking.js";

const today = "2026-12-04";
const draft = { date: "2026-12-02", environment: "outdoor", distance: "6", minutes: "50" };

test("accepts past outdoor and treadmill sessions and preserves decimal inputs", () => {
  assert.deepEqual(validateWalk(draft, today), {
    errors: {}, walk: { environment: "outdoor", distance_m: 6000, duration_seconds: 3000 },
  });
  const { walk } = validateWalk({ ...draft, environment: "treadmill", distance: "3,75", minutes: "40.01" }, today);
  assert.deepEqual(walk, { environment: "treadmill", distance_m: 3750, duration_seconds: 2400.6 });
  assert.equal(walkTitle(walk), "הליכה על הליכון");
  assert.equal(walkMetrics(walk), "3.75 ק״מ · 40.01 דקות");
});

test("validates the activity choice, real dates, positive values and precision", () => {
  const bad = { date: "2026-12-05", environment: "toString", distance: "0", minutes: "" };
  assert.deepEqual(Object.keys(validateWalk(bad, today).errors), ["environment", "date", "distance", "minutes"]);
  for (const date of ["2026-02-30", "", "2026-2-02"]) {
    assert.ok(validateWalk({ ...draft, date }, today).errors.date);
  }
  for (const distance of ["-1", "6.0001", "NaN"]) {
    assert.ok(validateWalk({ ...draft, distance }, today).errors.distance);
  }
  assert.ok(validateWalk({ ...draft, minutes: "1.111" }, today).errors.minutes);
});

test("requires a save response matching the exact session and walking details", () => {
  const { walk } = validateWalk(draft, today);
  const attempt = { sessionId: "walk-id", date: draft.date, walk };
  const session = { id: attempt.sessionId, kind: "walking", status: "completed", performed_on: draft.date };
  const savedWalk = { ...walk, session_id: attempt.sessionId };
  assert.equal(confirmsWalkSave({ session, walk: savedWalk }, attempt), true);
  assert.equal(confirmsWalkSave({ session, walk: { ...savedWalk, environment: "treadmill" } }, attempt), false);
  assert.equal(confirmsWalkSave({ session, walk: null }, attempt), false);
  assert.equal(confirmsWalkSave(null, attempt), false);
});

test("walking pace reports minutes and seconds per kilometer and skips invalid metrics", () => {
  assert.equal(walkPace({ distance_m: 6000, duration_seconds: 3000 }), "8:20");
  assert.equal(walkPace({ distance_m: 1000, duration_seconds: 479.7 }), "8:00");
  assert.equal(walkPace({ distance_m: 0, duration_seconds: 3000 }), null);
  assert.equal(walkPace({ distance_m: 6000 }), null);
});

test("period pace weights walks by distance and excludes rows without both metrics", () => {
  const totals = walkSummary([
    { walk: { distance_m: 6000, duration_seconds: 3000 } },
    { walk: { distance_m: 2000, duration_seconds: 600 } },
    { walk: { distance_m: null, duration_seconds: 60 } },
  ]);
  assert.equal(totals.distance_m, 8000);
  assert.equal(totals.duration_seconds, 3660);
  assert.equal(walkPace(totals.pace), "7:30");
});
