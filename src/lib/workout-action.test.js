import test from "node:test";
import assert from "node:assert/strict";
import { directions, toggleDirection } from "./workout-action.js";

test("independent progression directions round-trip and toggle off separately", () => {
  const codes = new Set();
  for (const w of [0, 1, -1]) for (const r of [0, 1, -1]) {
    const weight = w ? toggleDirection(null, "weight", w) : null;
    const both = r ? toggleDirection(weight, "reps", r) : weight;
    assert.deepEqual(directions(both), { weight: w, reps: r });
    if (r) assert.equal(toggleDirection(both, "reps", r), weight);
    if (w) assert.deepEqual(directions(toggleDirection(both,"weight",-w)), {weight:-w,reps:r});
    codes.add(both);
  }
  assert.equal(codes.size, 9);
  assert.equal(toggleDirection(null,"weight",1), "increase_weight");
  assert.deepEqual(directions("decrease_weight_more_reps"), {weight:-1,reps:1});
  assert.equal(toggleDirection("increase_weight","reps",-1), "increase_weight_fewer_reps");
  assert.equal(directions("future_action"), null);
});
