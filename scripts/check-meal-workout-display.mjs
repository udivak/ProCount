// Local App fixture. All Supabase responses, including workout history, are synthetic.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { api, server, html } from "./fixtures/app-server.mjs";
import { uuid, workout, food } from "./fixtures/trends.mjs";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const meal = { ...food("2026-12-29", 13, 240), name: "ארוחת ערב עם פריכיות, גבינת שמנת וסלמון בתוספת ירקות חתוכים", source: "ai", meal_type: "dinner" };
const exercises = ["חתירה באחיזה צרה במכונה", "משיכת פולי עליון באחיזה רחבה", "פשיטות מרפקים מעל הראש כנגד פולי תחתון", "לחיצת רגליים"];
const prior = new Map();
let browser, session, items;
try {
  await server.listen();
  const base = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE_PATH });
  const page = await browser.newPage({ isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "Asia/Jerusalem" });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date("2026-12-29T12:00:00+02:00"));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return url.pathname === "/" ?
      route.fulfill({ contentType: "text/html", body: await server.transformIndexHtml("/", html) }) : route.continue();
    if (url.origin !== api) return route.abort();
    const name = url.pathname.split("/").at(-1);
    if (name === "workout_previous_action") {
      const { p_exercise_id, p_exclude_session_id } = route.request().postDataJSON();
      assert.equal(p_exclude_session_id, session.id);
      return route.fulfill({ json: prior.has(p_exercise_id) ? [prior.get(p_exercise_id)] : [] });
    }
    const data = { entries: [meal], workout_sessions: [session], workout_session_exercises: items,
      workout_templates: [{ id: uuid(40), name: session.template_name, kind: "strength" }],
      workout_template_exercises: items.map(item => ({ ...item, template_id: uuid(40) })),
      training_exercises: items.map(item => ({ id: item.exercise_id, name: item.exercise_name, muscle_group: item.muscle_group })) };
    return route.fulfill({ json: data[name] ?? [] });
  });
  function openWorkout(day, name, ids) {
    session = workout(day, "2026-12-" + day, "strength", { status: "in_progress", template_name: name, revision: 1 });
    items = ids.map((i, position) => ({
      id: uuid(day * 100 + position), session_id: session.id, exercise_id: uuid(100 + i), exercise_name: exercises[i],
      status: "pending", position, revision: 1, muscle_group: "בדיקה", load_mode: "external",
      target_sets: Array(2).fill({ load_kg: 40, reps_min: 8, reps_max: 10 }),
    }));
  }
  const button = name => page.getByRole("button", { name, exact: typeof name === "string" });
  const list = page.locator("#active-workout-exercises button");
  const fits = el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
  const enter = async () => {
    await page.goto(base);
    await button("אימונים").click();
    await button(/המשך אימון ·/).click();
    await list.first().waitFor();
  };
  openWorkout(23, "A", [0, 1, 2]);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(base);
  const title = page.locator(".meal-copy strong");
  await title.waitFor();
  assert.equal(await title.innerText(), meal.name);
  assert.ok(await title.evaluate(fits));
  await title.click();
  const dialog = page.getByRole("dialog");
  const heading = dialog.getByText(meal.name, { exact: true });
  await heading.waitFor();
  await page.addStyleTag({ content: ".meal-copy strong, [role=dialog] section div { font-size: 24px !important }" });
  assert.ok(await title.evaluate(fits));
  assert.ok(await heading.evaluate(fits));
  assert.ok(await heading.evaluate(el => el.closest("section").scrollHeight <= el.closest("section").clientHeight + 1));
  for (const label of ["ערוך רישום", "מחק רישום"]) await button(label).click({ trial: true });

  await enter();
  assert.doesNotMatch(await list.evaluateAll(rows => rows.map(r => r.innerText).join("")), /↑|↓/);
  const saved = (index, action) => prior.set(items[index].exercise_id, {
    next_workout_action: action, performed_on: session.performed_on, set_position: 0, reps: 10, load_kg: 40, kind: "work",
  });
  saved(1, "increase_weight");
  saved(2, "more_reps");
  openWorkout(27, "C", [0, 3]);
  await enter();
  await list.first().click();
  await button("חזרה לרשימת התרגילים").click();
  assert.equal(await list.filter({ hasText: /↑|↓/ }).count(), 0);
  openWorkout(29, "A", [0, 1, 2]);
  await enter();
  await list.nth(1).filter({ hasText: "↑ להעלות משקל" }).waitFor();
  assert.match(await list.nth(2).innerText(), /↑ להוסיף חזרות/);
  assert.equal(await list.filter({ hasText: /↑|↓/ }).count(), 2);
  assert.equal(await list.filter({ hasText: /23\/12/ }).count(), 0);
  assert.equal(new Set(await list.evaluateAll(rows => rows.map(el => getComputedStyle(el).backgroundColor))).size, 3);
  await list.nth(1).click();
  await page.getByText(/סומן באימון הקודם/).filter({ hasText: "23/12" }).waitFor();
  await button("חזרה לרשימת התרגילים").click();

  prior.get(items[1].exercise_id).next_workout_action = "increase_weight_more_reps";
  prior.get(items[2].exercise_id).next_workout_action = "decrease_weight_more_reps";
  await enter();
  await list.nth(2).filter({ hasText: "↓ להוריד משקל" }).waitFor();
  assert.match(await list.nth(1).innerText(), /↑ להעלות משקל/);
  for (const width of [320, 402]) {
    await page.setViewportSize({ width, height: 675 });
    for (const row of [list.nth(1), list.nth(2)]) {
      assert.match(await row.innerText(), /↑ להוסיף חזרות/);
      assert.match(await row.innerText(), /0\/2/);
      assert.ok(await row.evaluate(fits));
    }
  }
  console.log("Meal names and workout reminders passed");
} finally {
  await browser?.close();
  await server.close();
}
