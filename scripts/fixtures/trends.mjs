export const today = "2026-12-05";
export const userId = "10000000-0000-4000-8000-000000000001";
export const uuid = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const food = (eaten_on, protein_g, calories, id = uuid(10000 + Number(eaten_on.slice(5).replace("-", "")))) => ({
  id, user_id: userId, eaten_on, protein_g, calories, entry_kind: "food", name: "אוכל לבדיקה",
  created_at: eaten_on + "T10:00:00Z", source: "manual", meal_type: "lunch",
});
export const nutrition = [
  food("2026-11-29", 120, 1800),
  { ...food("2026-11-30", 0, 0), entry_kind: "water", water_ml: 700 },
  food("2026-12-01", 150, 2100), food("2026-12-02", 0, 70),
  food("2026-12-03", 165, 2200), food("2026-12-04", 80, 900),
];
