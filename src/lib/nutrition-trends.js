import { trendWeeks } from "./date.js";
import { nutritionAverages, nutritionDays } from "./nutrition.js";

function summarize(rows) {
  const loggedRows = rows.filter(row => row.food_entries > 0);
  const averages = nutritionAverages(loggedRows);
  return {
    eligibleDays: rows.length,
    loggedDays: loggedRows.length,
    proteinMean: loggedRows.length ? averages.protein : null,
    caloriesMean: loggedRows.length ? averages.calories : null,
  };
}

export function nutritionTrend(entries, { today, range, dayMode, goal }) {
  const weeks = trendWeeks(today, range === "month" ? 4 : 1);
  const groups = weeks.map(({ start, end, dates }) => {
    const rows = nutritionDays(entries, dayMode === "all" ? dates : dates.slice(0, 5));
    return { start, end, ...summarize(rows), rows };
  });
  const rows = groups.flatMap(group => group.rows);
  goal = Number.isFinite(goal) && goal > 0 ? goal : null;
  return {
    ...summarize(rows),
    goal,
    goalDays: goal === null ? null : rows.filter(row => row.food_entries > 0 && row.protein_g >= goal).length,
    groups,
  };
}
