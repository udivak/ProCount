import assert from "node:assert/strict";
import test from "node:test";
import { food, nutrition, today } from "../../scripts/fixtures/trends.mjs";
import { nutritionTrend } from "./nutrition-trends.js";

const options = { today, range: "week", dayMode: "weekdays", goal: 150 };
const summary = (model) => [model.loggedDays, model.eligibleDays, model.proteinMean, model.caloriesMean, model.goalDays];

test("N1 averages food days only and tracks coverage across included days", () => {
  assert.deepEqual(summary(nutritionTrend(nutrition, options)), [4, 5, 108.75, 1542.5, 2]);
  assert.deepEqual(summary(nutritionTrend(nutrition, { ...options, dayMode: "all" })), [5, 7, 103, 1414, 2]);
});

test("N2 weighs the four-week mean by food days and keeps missing weeks null", () => {
  const model = nutritionTrend([...nutrition, food("2026-11-22", 50, 500)], { ...options, range: "month" });
  assert.deepEqual(summary(model), [5, 20, 97, 1334, 2]);
  assert.deepEqual(model.groups.map(group => group.proteinMean), [null, null, 50, 108.75]);
});

test("N3 evaluates goals before rounding", () => {
  assert.deepEqual(summary(nutritionTrend([food("2026-12-03", 149.9, 0)], options)), [1, 5, 149.9, 0, 0]);
});

test("water does not populate food averages", () => {
  assert.deepEqual(summary(nutritionTrend([nutrition[1]], options)), [0, 5, null, null, 0]);
});

test("a food record with zero protein and calories is a logged day", () => {
  assert.deepEqual(summary(nutritionTrend([food("2026-12-03", 0, 0)], options)), [1, 5, 0, 0, 0]);
});

test("invalid goals do not suppress averages", () => {
  for (const goal of [0, -1, NaN, Infinity, null]) {
    const result = nutritionTrend(nutrition, { ...options, goal });
    assert.deepEqual(summary(result), [4, 5, 108.75, 1542.5, null]);
    assert.equal(result.goal, null);
  }
});

test("future rows and slots are excluded", () => {
  const model = nutritionTrend(nutrition, { ...options, today: "2026-12-01" });
  assert.deepEqual(summary(model), [2, 3, 135, 1950, 1]);
  assert.equal(model.groups[0].rows.at(-1).date, "2026-12-01");
});
