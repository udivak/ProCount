import assert from "node:assert/strict";
import test from "node:test";
import { sessions, today, workout, workSets } from "../../scripts/fixtures/trends.mjs";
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

