import test from "node:test";
import assert from "node:assert/strict";
import { exerciseDescription, importNote, guidance } from "./exercise-descriptions.js";

test("every original plan exercise has guidance or an explicit reason to wait", () => {
  assert.equal(new Set(guidance.map(g => g.name)).size, 22);
  for (const g of guidance) {
    const item = { exercise_name: g.name, muscle_group: g.group, display_name_override: "כינוי" };
    assert.ok(exerciseDescription(item) || g.pending);
    assert.equal(exerciseDescription({ ...item, equipment: "ציוד אחר" }), null);
    assert.equal(exerciseDescription({ ...item, muscle_group: "אחר" }), null);
  }
  assert.ok(exerciseDescription({ exercise_name: "האק סקוואט (hack squat)", muscle_group: "רגליים" }));
  assert.equal(importNote("ערכי הסטים הועתקו מהאפליקציה הקודמת כפי שהוצגו; המאמן לא הגדיר שם יעד. המשקל הועתק ללא המרה. תוספת אישית"), false);
});
