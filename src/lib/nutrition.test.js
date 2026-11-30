// Run: npm test   (node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { CALORIE_GOAL, calorieBalance, dailyTotals, dailyWaterTotal, remainingProtein, pct, dailyPace, streak, weekSeries, weeklyAverageSeries, avgCaloriesPerActiveDay, proteinPer100g, gramsPerServing, entriesByMeal, proteinSuggestion } from "./nutrition.js";

test("dailyTotals sums one day, ignores others", () => {
  const e = [
    { eaten_on: "2026-06-18", protein_g: 30, calories: 200 },
    { eaten_on: "2026-06-18", protein_g: 20, calories: 100 },
    { eaten_on: "2026-06-17", protein_g: 99, calories: 999 },
  ];
  assert.deepEqual(dailyTotals(e, "2026-06-18"), { protein: 50, calories: 300, count: 2 });
});

test("dailyTotals on an empty day is zero", () => {
  assert.deepEqual(dailyTotals([], "2026-06-18"), { protein: 0, calories: 0, count: 0 });
});

test("water totals are isolated by day and excluded from food totals", () => {
  const entries = [
    { eaten_on: "2026-06-18", entry_kind: "water", water_ml: 500, protein_g: 0, calories: 0 },
    { eaten_on: "2026-06-18", entry_kind: "water", water_ml: 250, protein_g: 0, calories: 0 },
    { eaten_on: "2026-06-18", protein_g: 20, calories: 120 },
    { eaten_on: "2026-06-17", entry_kind: "water", water_ml: 700, protein_g: 0, calories: 0 },
  ];
  assert.equal(dailyWaterTotal(entries, "2026-06-18"), 750);
  assert.equal(dailyWaterTotal(entries, "2026-06-17"), 700);
  assert.deepEqual(dailyTotals(entries, "2026-06-18"), { protein: 20, calories: 120, count: 1 });
});

test("water-only days do not count as active calorie-trend days", () => {
  const entries = [
    { eaten_on: "2026-06-18", entry_kind: "water", water_ml: 500, calories: 0 },
    { eaten_on: "2026-06-19", calories: 400 },
  ];
  assert.equal(avgCaloriesPerActiveDay(entries, ["2026-06-18", "2026-06-19"]), 400);
});

test("remainingProtein never goes negative", () => {
  assert.equal(remainingProtein(40, 175), 135);
  assert.equal(remainingProtein(200, 175), 0);
});

test("pct caps at 1 and guards a zero goal", () => {
  assert.equal(pct(0, 175), 0);
  assert.equal(pct(350, 175), 1);
  assert.equal(pct(50, 0), 0);
});

test("calorieBalance keeps remaining and overage signed while progress caps", () => {
  assert.equal(CALORIE_GOAL, 2250);
  assert.equal(calorieBalance(1125), 1125);
  assert.equal(calorieBalance(1125.5), 1124);
  assert.equal(calorieBalance(2300), -50);
  assert.equal(calorieBalance(2250.5), -1);
  assert.equal(pct(2300, CALORIE_GOAL), 1);
});

test("pct maps protein progress to normalized arc offsets", () => {
  assert.deepEqual([0, 50, 75, 100, 150, 225].map((protein) => ({
    progress: pct(protein, 150),
    offset: 100 * (1 - pct(protein, 150)),
  })), [
    { progress: 0, offset: 100 },
    { progress: 1 / 3, offset: 200 / 3 },
    { progress: 1 / 2, offset: 50 },
    { progress: 2 / 3, offset: 100 / 3 },
    { progress: 1, offset: 0 },
    { progress: 1, offset: 0 },
  ]);
});

test("dailyPace labels protein progress against the elapsed local day", () => {
  const noon = new Date(2026, 7, 22, 12, 0, 0);
  assert.deepEqual(dailyPace(90, 150, noon), { progressPct: 60, elapsedPct: 50, status: "excellent" });
  assert.deepEqual(dailyPace(60, 150, noon), { progressPct: 40, elapsedPct: 50, status: "good" });
  assert.deepEqual(dailyPace(30, 150, noon), { progressPct: 20, elapsedPct: 50, status: "behind" });
});

test("streak: today below goal doesn't break a prior run", () => {
  const from = new Date("2026-06-18T12:00:00");
  const byDay = { "2026-06-18": 40, "2026-06-17": 160, "2026-06-16": 151, "2026-06-15": 150, "2026-06-14": 10 };
  assert.equal(streak(byDay, 150, from), 3);
});

test("streak: counts today when met, stops at first miss", () => {
  const from = new Date("2026-06-18T12:00:00");
  const byDay = { "2026-06-18": 180, "2026-06-17": 200, "2026-06-16": 100 };
  assert.equal(streak(byDay, 150, from), 2);
});

test("streak is zero with no goal", () => {
  assert.equal(streak({ "2026-06-18": 999 }, 0), 0);
});

test("weeklyAverageSeries averages protein per day, counting empty days as zero", () => {
  const entries = [
    { eaten_on: "2026-06-15", protein_g: 70 },
    { eaten_on: "2026-06-16", protein_g: 70 },
    { eaten_on: "2026-06-17", protein_g: 70 },
  ];
  const weeks = [
    ["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19", "2026-06-20", "2026-06-21"],
    ["2026-06-22", "2026-06-23", "2026-06-24", "2026-06-25", "2026-06-26", "2026-06-27", "2026-06-28"],
  ];
  const s = weeklyAverageSeries(entries, weeks);
  assert.equal(s.length, 2);
  assert.equal(s[0].protein, 30); // round(210/7)
  assert.equal(s[1].protein, 0);  // no entries that week
  assert.deepEqual(s[0].dates, weeks[0]);
});

test("proteinPer100g derives from grams eaten", () => {
  assert.equal(proteinPer100g(75, 250), 30); // 250g chicken breast → 30g/100g
  assert.equal(proteinPer100g(31, 100), 31);
});

test("proteinPer100g returns null for missing/zero/negative grams", () => {
  assert.equal(proteinPer100g(75, null), null);
  assert.equal(proteinPer100g(75, 0), null);
  assert.equal(proteinPer100g(75, undefined), null);
  assert.equal(proteinPer100g(75, -10), null);
});

test("gramsPerServing parses gram-denominated units, null otherwise", () => {
  assert.equal(gramsPerServing("100 גרם"), 100); // 2× → 200g eaten, the salmon case
  assert.equal(gramsPerServing("250גרם"), 250);
  assert.equal(gramsPerServing("100g"), 100);
  assert.equal(gramsPerServing("מנה"), null);
  assert.equal(gramsPerServing("2 ביצים"), null); // number but not grams → unknown, not 2g
  assert.equal(gramsPerServing(null), null);
});

test("weekSeries fills missing days with zero, in order", () => {
  const e = [{ eaten_on: "2026-06-17", protein_g: 50 }];
  assert.deepEqual(weekSeries(e, ["2026-06-16", "2026-06-17", "2026-06-18"]), [
    { date: "2026-06-16", protein: 0 },
    { date: "2026-06-17", protein: 50 },
    { date: "2026-06-18", protein: 0 },
  ]);
});

test("entriesByMeal groups entries in meal order and keeps legacy entries in snacks", () => {
  const groups = entriesByMeal([
    { name: "snack", meal_type: "snack", protein_g: 9 },
    { name: "lunch", meal_type: "lunch", protein_g: 30 },
    { name: "legacy", protein_g: 5 },
  ]);
  assert.deepEqual(groups.map(({ type, protein, entries }) => ({ type, protein, names: entries.map((entry) => entry.name) })), [
    { type: "lunch", protein: 30, names: ["lunch"] },
    { type: "snack", protein: 14, names: ["snack", "legacy"] },
  ]);
});

test("entriesByMeal hides water entries", () => {
  const groups = entriesByMeal([
    { name: "מים", entry_kind: "water", water_ml: 500, meal_type: "snack", protein_g: 0 },
    { name: "lunch", meal_type: "lunch", protein_g: 30 },
  ]);
  assert.deepEqual(groups.map(({ type, entries }) => ({ type, names: entries.map((entry) => entry.name) })), [
    { type: "lunch", names: ["lunch"] },
  ]);
});

test("proteinSuggestion finds the closest one- or two-food match within 10g overage", () => {
  const foods = [
    { name: "יוגורט", protein_g: 20 },
    { name: "ביצים", protein_g: 12 },
    { name: "טונה", protein_g: 30 },
  ];
  assert.deepEqual(proteinSuggestion(foods, 32), { foods: [foods[0], foods[1]], protein: 32 });
  assert.deepEqual(proteinSuggestion(foods, 25), { foods: [foods[2]], protein: 30 });
  assert.equal(proteinSuggestion(foods, 55), null);
  assert.equal(proteinSuggestion(foods, 0), null);
});

test("range averages include empty protein days and exclude water-only calorie days", async () => {
  const { rangeAverages } = await import("./nutrition.js");
  const dates = Array.from({length:28}, (_,i) => `2026-11-${String(i+1).padStart(2,"0")}`);
  const entries = [{eaten_on:dates[0],protein_g:84,calories:400}, {eaten_on:dates[27],protein_g:56,calories:600},
    {eaten_on:dates[25],entry_kind:"water",water_ml:700}];
  assert.deepEqual(rangeAverages(entries, dates), {protein:5, calories:500});
  assert.deepEqual(rangeAverages(entries, dates.slice(-7)), {protein:8, calories:600});
});

test("journal and trends agree with the database when decimal entries exactly meet the goal", () => {
  const date = "2026-10-24";
  const entries = [68.6, 59.8, 31.6].map(protein_g => ({ eaten_on: date, protein_g }));
  assert.equal(dailyTotals(entries, date).protein, 160);
  assert.equal(weekSeries(entries, [date])[0].protein, 160);
});
