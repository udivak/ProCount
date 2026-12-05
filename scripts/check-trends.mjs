import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { food, nutrition, otherUserId, rowExercise, sessions, userId, uuid, workout, workSet, workSets } from "./fixtures/trends.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
function filterRows(rows, params) {
  const conditions = {
    eq: (value, target) => String(value) === target,
    gte: (value, target) => value >= target,
    lte: (value, target) => value <= target,
    gt: (value, target) => value > target,
    neq: (value, target) => String(value) !== target,
  };
  for (const [key, filter] of params) {
    const split = filter.indexOf(".");
    const compare = conditions[filter.slice(0, split)];
    if (!Object.hasOwn(conditions, filter.slice(0, split))) continue;
    rows = rows.filter(row => compare(key.split(".").reduce((value, part) => value?.[part], row), filter.slice(split + 1)));
  }
  if (params.get("order") === "id.asc") rows = [...rows].sort((a, b) => a.id.localeCompare(b.id));
  return rows.slice(Number(params.get("offset") || 0), params.has("limit") ? Number(params.get("offset") || 0) + Number(params.get("limit")) : undefined);
}

const api = "http://127.0.0.1:54321";
const fixtureEntry = "virtual:trends-fixture";
const server = await createServer({
  plugins: [{
    name: "trends-fixture",
    resolveId(id) { if (id === fixtureEntry) return "\0" + id; },
    load(id) {
      if (id !== "\0" + fixtureEntry) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import App from "/src/App.jsx";
        import "/src/index.css";
        const root = createRoot(document.getElementById("root"));
        window.fixtureUser = user => root.render(React.createElement(App, {
          key: user, session: { user: { id: user, email: "fixture@example.test" } },
        }));
        window.fixtureUser(new URLSearchParams(location.search).get("user") || ${JSON.stringify(userId)});
      `;
    },
  }],
  envFile: false,
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(api),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("synthetic-key"),
  },
  optimizeDeps: { include: ["react", "react-dom/client"] },
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
const html = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>
<script type="module" src="/@id/__x00__virtual:trends-fixture"></script></html>`;
let browser;
try {
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    headless: true,
    args: ["--disable-background-networking"],
    ...(process.env.CHROME_EXECUTABLE_PATH ? { executablePath: process.env.CHROME_EXECUTABLE_PATH } : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    timezoneId: "Asia/Jerusalem", serviceWorkers: "block",
  });
  page.setDefaultTimeout(3000);
  const errors = [];
  const requests = [];
  let activeUser = userId;
  let journal = [...nutrition, food("2026-11-22", 50, 500)];
  let profile = { protein_goal_g: 150, name: "בדיקה" };
  let training = sessions;
  let sets = workSets;
  let failLaterPage = false;
  let failNutrition = false;
  let delayWorkout = null;
  let failProgress = false;
  let delayJournal = null;
  const screenshot = async (name) => {
    const folder = process.env.TRENDS_SCREENSHOT_DIR;
    if (!folder) return;
    await mkdir(folder, { recursive: true });
    await page.screenshot({ path: join(folder, `${name}.png`), animations: "disabled" });
  };
  const workoutLocation = `workout-location:${userId}`;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00+02:00"));
  const handleRequest = async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if (url.pathname === "/trends-fixture") {
        return route.fulfill({ contentType: "text/html", body: await server.transformIndexHtml(url.pathname, html) });
      }
      return route.continue();
    }
    if (url.origin !== api) return route.abort();
    requests.push(url);
    const resource = url.pathname.replace("/rest/v1/", "");
    if (resource === "entries" && route.request().method() === "DELETE") {
      const deleted = filterRows(journal, url.searchParams);
      journal = journal.filter(row => !deleted.includes(row));
      return route.fulfill({ json: deleted });
    }
    if (resource === "profile" && route.request().method() === "POST") {
      profile = { ...profile, ...route.request().postDataJSON() };
      return route.fulfill({ status: 201, json: [] });
    }
    if (resource === "entries" && failNutrition) return route.fulfill({ status: 500, json: { message: "fixture" } });
    if (resource === "workout_sets" && failLaterPage && url.searchParams.has("id")) {
      return route.fulfill({ status: 500, json: { message: "fixture page two" } });
    }
    if (resource === "rpc/workout_progress" && failProgress) return route.fulfill({ status: 500, json: { message: "fixture" } });
    const select = url.searchParams.get("select") || "";
    const sessionExercises = [];
    if (resource === "workout_session_exercises" || (resource === "workout_sessions" && select.includes("workout_session_exercises!inner"))) {
      const byId = new Map();
      for (const set of sets) {
        const exercise = set.workout_session_exercises;
        if (!byId.has(exercise.id)) byId.set(exercise.id, {
          ...exercise, status: "completed", target_sets: [], position: 0, notes: "", workout_sets: [],
        });
        if (set.kind === "work") byId.get(exercise.id).workout_sets.push(set);
      }
      sessionExercises.push(...byId.values());
    }
    const sessionRows = select.includes("workout_session_exercises!inner") && resource === "workout_sessions"
      ? training.filter(session => sessionExercises.some(item => item.session_id === session.id))
        .map(session => ({ ...session, workout_session_exercises: sessionExercises.filter(item => item.session_id === session.id) }))
      : training;
    const progressRows = () => {
      const params = route.request().postDataJSON();
      assert.equal(params.p_exercise_id, rowExercise.id);
      assert.equal(params.p_template_id, null);
      assert.equal(params.p_since, "2026-09-06");
      return sets.filter(set => set.workout_session_exercises.exercise_id === params.p_exercise_id).map(set => {
        const exercise = set.workout_session_exercises;
        const session = training.find(row => row.id === exercise.session_id);
        return { ...set, ...exercise, set_id: set.id, performed_on: session.performed_on,
          template_name: session.template_name, set_position: set.position };
      });
    };
    const resources = {
      entries: journal, foods: [],
      workout_sessions: sessionRows, workout_sets: sets, workout_session_exercises: sessionExercises,
      training_exercises: [{ ...rowExercise, user_id: userId, archived_at: null }],
      workout_templates: [], workout_template_exercises: [], workout_swim_details: [],
      "rpc/analytics_workout_summary": { from: "2026-11-29", to: "2026-12-05", strength: { sessions: 3 }, walking: { sessions: 1 }, swimming: { sessions: 0 } },
      "rpc/workout_progress": resource === "rpc/workout_progress" ? progressRows() : [],
      profile,
      "rpc/connector_clients": [], "rpc/analytics_protein_streak": 0,
    };
    if (!Object.hasOwn(resources, resource)) {
      errors.push(`Unexpected request ${url.pathname}`);
      return route.fulfill({ status: 404, json: {} });
    }
    const rows = resources[resource];
    if (resource === "workout_sessions" && delayWorkout) await delayWorkout;
    if (resource === "entries" && delayJournal) await delayJournal;


    if (!Array.isArray(rows)) return route.fulfill({ json: rows });
    const filters = new URLSearchParams(url.search);
    if (sessionRows !== training) filters.delete("workout_session_exercises.workout_sets.kind");
    return route.fulfill({ json: filterRows(rows.filter(row => !row.user_id || row.user_id === activeUser), filters) });
  };
  await page.route("**/*", handleRequest);
  await page.goto(base + "/trends-fixture");
  await page.getByRole("button", { name: "מגמות", exact: true }).click().catch(error => {
    throw new Error(`Unable to open trends: ${errors.join(", ")}`, { cause: error });
  });
  await page.getByText("109", { exact: true }).waitFor();
  await page.getByText("תיעדת אוכל ב־4 מתוך 5 ימי מעקב").waitFor();
  await screenshot("nutrition");
  await page.getByRole("button", { name: "כל השבוע" }).click();
  await page.getByText("103", { exact: true }).waitFor();
  await page.getByText("2 מתוך 5", { exact: true }).waitFor();
  await page.getByText("פירוט לפי יום").click();
  await page.getByText("ללא תיעוד", { exact: true }).first().waitFor();
  await page.getByText("0 גרם", { exact: true }).waitFor();
  await page.getByText("80 גרם", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "מגמות", exact: true }).click();
  await page.getByText("103", { exact: true }).waitFor();
  await page.getByRole("button", { name: "א׳–ה׳" }).click();
  await page.getByRole("button", { name: "4 שבועות" }).click();
  await page.getByText("97", { exact: true }).waitFor();
  await page.getByRole("button", { name: "הוסף מזון" }).click();
  await page.getByRole("button", { name: "סגור", exact: true }).click();
  assert.ok(!requests.some(url => url.pathname.endsWith("analytics_protein_streak")));
  const workoutReads = () => requests.filter(url => /workout|training_exercises/.test(url.pathname));
  assert.equal(workoutReads().length, 0);
  await page.getByRole("tab", { name: "אימונים", exact: true }).click();
  const weeks = page.getByRole("group", { name: "שבועות אימון" });
  await weeks.getByRole("button").nth(3).waitFor();
  await page.getByText("4 אימונים השבוע", { exact: true }).waitFor();
  await page.getByText("3 כוח", { exact: true }).waitFor();
  await screenshot("training");
  assert.equal(await page.getByRole("button", { name: "הוסף מזון" }).count(), 0);
  assert.deepEqual(workoutReads().map(url => url.pathname).sort(), ["/rest/v1/workout_sessions", "/rest/v1/workout_sets"]);
  await weeks.getByRole("button").nth(2).click();
  await page.getByText("1 כוח", { exact: true }).waitFor();
  assert.equal(workoutReads().length, 2);
  const [sessionQuery, setQuery] = [
    workoutReads().find(url => url.pathname.endsWith("workout_sessions")),
    workoutReads().find(url => url.pathname.endsWith("workout_sets")),
  ].map(url => url.searchParams);
  const parent = "workout_session_exercises.workout_sessions";
  for (const query of [sessionQuery, setQuery]) {
    assert.equal(query.get("user_id"), `eq.${userId}`);
    assert.equal(query.get("order"), "id.asc");
    assert.equal(query.get("limit"), "1000");
  }
  assert.equal(sessionQuery.get("status"), "eq.completed");
  assert.deepEqual(sessionQuery.getAll("performed_on"), ["gte.2026-10-11", "lte.2026-12-05"]);
  assert.equal(setQuery.get("kind"), "eq.work");
  assert.equal(setQuery.get(parent + ".status"), "eq.completed");
  assert.equal(setQuery.get(parent + ".kind"), "eq.strength");
  assert.deepEqual(setQuery.getAll(parent + ".performed_on"), ["gte.2026-10-11", "lte.2026-12-05"]);
  assert.match(setQuery.get("select"), /workout_session_exercises!inner.*workout_sessions!inner/);

  const nutritionTab = page.getByRole("tab", { name: "תזונה", exact: true });
  const trainingTab = page.getByRole("tab", { name: "אימונים", exact: true });
  const alert = page.getByRole("alert");
  failNutrition = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await nutritionTab.click();
  await alert.getByText(/טעינת נתוני התזונה נכשלה/).waitFor();
  training = Array.from({ length: 1001 }, (_, i) => workout(2000 + i, "2026-12-04"));
  sets = Array.from({ length: 1001 }, (_, i) => workSet(4000 + i, training[0], rowExercise, 90, 10));
  training.push(workout(5001, "2026-12-04", "swimming", { user_id: otherUserId }),
    workout(5002, "2026-12-04", "walking", { status: "cancelled" }));
  failLaterPage = true;
  await trainingTab.click();
  await alert.getByText("טעינת מגמות האימונים נכשלה").waitFor();
  await screenshot("training-error");
  assert.equal(await weeks.count(), 0);
  const secondPages = workoutReads().filter(url => url.searchParams.get("id")?.startsWith("gt."));
  assert.equal(secondPages.length, 2);
  failLaterPage = false;
  await alert.getByRole("button", { name: "נסה שוב" }).click();
  await weeks.getByRole("button").last().click();
  await page.getByText("1,001 אימונים השבוע", { exact: true }).waitFor();
  await page.getByRole("button", { name: /גב.*1,001 סטים/ }).waitFor();

  let release;
  delayWorkout = new Promise(resolve => { release = resolve; });
  const firstResume = workoutReads().length;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("status").getByText("מעדכן…").waitFor();
  await nutritionTab.click();
  const delayed = delayWorkout;
  delayWorkout = null;
  training = sessions;
  sets = workSets;
  await trainingTab.click();
  await page.getByText("4 אימונים השבוע", { exact: true }).waitFor();
  release();
  await delayed;
  assert.equal(await page.getByText("1,001 אימונים השבוע", { exact: true }).count(), 0);
  assert.ok(workoutReads().length - firstResume <= 6, "resume notifications shared one read per root");
  const muscleCard = page.getByRole("region", { name: "סטי עבודה לפי שריר" });
  const backGroup = muscleCard.getByRole("button", { name: /גב.*6 סטים.*קודם 2/ });
  await backGroup.click();
  await muscleCard.getByText(/חתירה באחיזה צרה במכונה.*6 סטים/).waitFor();
  await weeks.getByRole("button").nth(2).click();
  assert.equal(await muscleCard.getByRole("button", { expanded: true }).count(), 0);
  const rowGain = page.getByRole("button", { name: /חתירה באחיזה צרה במכונה.*עוד 2 חזרות ב־92.5 ק״ג/ });
  await rowGain.click();
  await page.getByText(/8 חזרות ב־92.5 ק״ג.*כוח 1/).waitFor();
  await page.getByText(/10 חזרות ב־92.5 ק״ג.*כוח 4/).waitFor();
  await weeks.getByRole("button").last().click();
  await rowGain.scrollIntoViewIfNeeded();
  await screenshot("training-comparison");
  await weeks.getByRole("button").nth(2).click();
  const liftLink = page.getByRole("button", { name: "לכל ביצועי התרגיל" });
  const returnToTrends = page.getByRole("button", { name: "חזרה למגמות" });
  await page.evaluate(({ key, old }) => localStorage.setItem(key, old), {
    key: workoutLocation, old: JSON.stringify({ date: "2026-12-05", tab: "plan" }),
  });
  await liftLink.scrollIntoViewIfNeeded();
  const scrollTop = () => page.locator(".app-scroll").evaluate(node => node.scrollTop);
  const position = await scrollTop();
  await liftLink.click();
  await page.getByRole("tab", { name: "התקדמות", selected: true }).waitFor();
  await page.getByRole("button", { name: "3 חודשים", pressed: true }).waitFor();
  assert.equal(await page.getByLabel("תכנית אימון").inputValue(), "");
  const comparison = page.getByRole("region", { name: "השוואת ביצועים" });
  await comparison.getByRole("heading", { name: rowExercise.name }).waitFor();
  await comparison.getByRole("button", { name: /כוח 1/ }).click();
  await page.getByRole("button", { name: "חזרה להתקדמות" }).click();
  await returnToTrends.click();
  await liftLink.waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "לכל ביצועי התרגיל");
  assert.equal(await weeks.getByRole("button").nth(2).getAttribute("aria-pressed"), "true");
  assert.ok(Math.abs(await scrollTop() - position) <= 2);
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).tab, workoutLocation), "plan");

  await weeks.getByRole("button").last().click();
  const walkLink = page.getByRole("button", { name: "להתקדמות בהליכה" });
  await walkLink.click();
  await page.getByRole("button", { name: "הליכה", exact: true, pressed: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 460 });
  await returnToTrends.click();
  await walkLink.waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === "להתקדמות בהליכה");
  assert.ok(await walkLink.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.top >= document.querySelector(".app-scroll").getBoundingClientRect().top &&
      rect.bottom <= document.querySelector(".bottom-nav").getBoundingClientRect().top;
  }), "restored focus is visible after the viewport gets shorter");
  await page.setViewportSize({ width: 390, height: 844 });

  failProgress = true;
  await liftLink.click();
  await alert.getByText(/טעינת הביצועים נכשלה/).waitFor();
  sets = workSets.filter(set => set.workout_session_exercises.session_id !== uuid(4));
  await returnToTrends.click();
  await page.waitForFunction(() => document.activeElement?.textContent === "איפה התקדמתי?");
  assert.equal(await liftLink.count(), 0);
  await page.getByRole("button", { name: "אימונים", exact: true }).click();
  await page.getByRole("tab", { name: "תכנית", selected: true }).waitFor();
  assert.equal(await returnToTrends.count(), 0);
  failNutrition = false;
  failProgress = false;
  sets = workSets;
  const todayButton = page.getByRole("button", { name: "היום", exact: true });
  const trendsButton = page.getByRole("button", { name: "מגמות", exact: true });
  await trendsButton.click();
  await walkLink.waitFor();
  const swim = workout(80, "2026-12-05", "swimming", {
    workout_swim_details: { distance_m: 1000, pool_length_m: 25, length_count: 40, duration_seconds: 1800, stroke: "freestyle" },
  });
  training = [...sessions, swim];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const swimLink = page.getByRole("button", { name: "להתקדמות בשחייה" });
  await swimLink.click();
  await page.getByRole("button", { name: "שחייה", exact: true, pressed: true }).waitFor();
  await page.clock.setFixedTime(new Date("2026-12-06T00:01:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await returnToTrends.click();
  await page.getByText("לא תועדו אימונים השבוע · עד היום").waitFor();
  assert.equal(await scrollTop(), 0);
  assert.equal(await weeks.getByRole("button").last().getAttribute("aria-pressed"), "true");

  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await nutritionTab.focus();
  await nutritionTab.press("Home");
  assert.equal(await nutritionTab.getAttribute("aria-selected"), "true");
  await nutritionTab.press("ArrowLeft");
  assert.equal(await trainingTab.getAttribute("aria-selected"), "true");
  await page.waitForFunction(() => document.activeElement?.textContent === "אימונים");
  await trainingTab.press("ArrowRight");
  await page.getByRole("button", { name: "השבוע", exact: true }).press("Enter");
  await page.getByText("109", { exact: true }).waitFor();
  await page.getByRole("button", { name: "הגדרות" }).click();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "הגדל יעד חלבון" }).click();
  await page.getByRole("button", { name: "חזרה", exact: true }).click();
  await page.getByText("1 מתוך 4", { exact: true }).waitFor();

  const localDayEntry = food("2026-12-05", 30, 500);
  journal = [...journal, localDayEntry];
  await todayButton.click();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText(localDayEntry.name, { exact: true }).waitFor();
  let releaseJournal;
  delayJournal = new Promise(resolve => { releaseJournal = resolve; });
  const heldRead = page.waitForRequest(request => new URL(request.url()).pathname.endsWith("/entries") && request.method() === "GET");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await heldRead;
  await page.getByRole("button", { name: "מחק אוכל לבדיקה", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "מחק", exact: true }).click();
  await page.getByText(localDayEntry.name, { exact: true }).waitFor({ state: "hidden" });
  delayJournal = null;
  const freshJournal = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/entries") && response.request().method() === "GET" && !response.url().includes("id=eq."));
  releaseJournal();
  await freshJournal;
  assert.equal(await page.getByText(localDayEntry.name, { exact: true }).count(), 0);

  await trendsButton.click();
  profile = { ...profile, protein_goal_g: 250 };
  journal = [food("2026-11-29", 310, 100), nutrition[1], food("2026-12-02", 0, 0)];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText(/יעד יומי.*250 גרם/).waitFor();
  const plot = await page.locator("[data-trend-goal]").evaluate(line => {
    const container = line.parentElement;
    const bars = [...container.querySelectorAll("[data-trend-bar]")];
    return { line: line.getBoundingClientRect().top, peak: bars[0].getBoundingClientRect().top,
      labels: container.nextElementSibling.getBoundingClientRect().top };
  });
  assert.ok(plot.peak < plot.line && plot.line < plot.labels);
  await page.getByText("פירוט לפי יום").press("Space");
  const detail = page.locator("details[open]");
  await detail.getByText("ללא תיעוד", { exact: true }).first().waitFor();
  await detail.getByText("0 גרם", { exact: true }).waitFor();
  assert.match(await detail.ariaSnapshot(), /30.11.*ללא תיעוד/);
  assert.match(await detail.ariaSnapshot(), /2.12.*0 גרם/);
  journal = [nutrition[1]];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText("אין רישומי אוכל בימי המעקב שנבחרו").waitFor();
  await page.getByText(/0 מתוך 5 ימי מעקב/).waitFor();

  const sizes = [{ width: 320, height: 568 }, { width: 390, height: 844 },
    { width: 430, height: 932 }, { width: 768, height: 1024 }, { width: 390, height: 844, zoom: true }];
  await page.addStyleTag({ content: ":root { --safe-area-bottom: 34px; }" });
  for (const { zoom, ...viewport } of sizes) {
    await page.setViewportSize(viewport);
    await page.evaluate(zoom => { document.documentElement.style.fontSize = zoom ? "200%" : ""; }, zoom);
    for (const tab of [nutritionTab, trainingTab]) {
      await tab.click();
      const panel = page.getByRole("tabpanel");
      await panel.getByRole("heading", { level: 2 }).first().waitFor();
      const geometry = await panel.evaluate(node => {
        const controls = [...node.querySelectorAll("button, summary")].filter(element => element.getClientRects().length);
        return { direction: getComputedStyle(node).direction, overflow: node.scrollWidth - node.clientWidth,
          short: controls.filter(element => element.getBoundingClientRect().height < 44).map(element => element.textContent) };
      });
      assert.equal(geometry.direction, "rtl");
      assert.ok(geometry.overflow <= 1, JSON.stringify({ viewport, zoom, ...geometry }));
      assert.deepEqual(geometry.short, []);
      await page.locator(".app-scroll").evaluate(node => { node.scrollTop = node.scrollHeight; });
      assert.ok(await panel.evaluate(node => {
        const lastCard = [...node.querySelectorAll("section")].at(-1);
        const bottom = document.querySelector(".h-fab, .bottom-nav").getBoundingClientRect().top;
        return lastCard.getBoundingClientRect().bottom <= bottom;
      }), `Last card clear of navigation at ${viewport.width}, zoom=${!!zoom}`);
    }
  }

  let releaseAccount;
  delayWorkout = new Promise(resolve => { releaseAccount = resolve; });
  const pendingAccount = page.waitForRequest(request => new URL(request.url()).searchParams.get("user_id") === `eq.${userId}`);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await pendingAccount;
  delayWorkout = null;
  activeUser = otherUserId;
  profile = null;
  await page.evaluate(id => window.fixtureUser(id), otherUserId);
  await page.getByRole("region", { name: "חלבון: 0 מתוך 160 גרם" }).waitFor();
  await trendsButton.click();
  assert.equal(await nutritionTab.getAttribute("aria-selected"), "true");
  assert.equal(await page.getByRole("button", { name: "א׳–ה׳" }).getAttribute("aria-pressed"), "true");
  await page.getByText("לא הוגדר יעד חלבון", { exact: true }).waitFor();
  assert.equal(await page.locator("[data-trend-goal]").count(), 0);
  await trainingTab.click();
  await page.getByText("לא תועדו אימונים השבוע", { exact: true }).waitFor();
  releaseAccount();
  assert.equal(await page.getByText("3 כוח", { exact: true }).count(), 0);
  activeUser = userId;
  profile = { protein_goal_g: 150, name: "בדיקה" };
  journal = nutrition;
  for (const preference of ["unexpected", "blocked"]) {
    const isolated = await browser.newPage({ timezoneId: "Asia/Jerusalem", serviceWorkers: "block" });
    try {
      await isolated.addInitScript(({ key, preference }) => {
        if (preference === "blocked") {
          for (const method of ["getItem", "setItem"]) {
            const original = Storage.prototype[method];
            Storage.prototype[method] = function (name, ...values) {
              if (name === key) throw new DOMException("Unavailable", "SecurityError");
              return original.call(this, name, ...values);
            };
          }
        } else localStorage.setItem(key, preference);
      }, { key: `trends-food-days:v1:${userId}`, preference });
      await isolated.clock.setFixedTime(new Date("2026-12-05T12:00:00+02:00"));
      await isolated.route("**/*", handleRequest);
      await isolated.goto(base + "/trends-fixture");
      await isolated.getByRole("button", { name: "מגמות", exact: true }).click();
      await isolated.getByText("109", { exact: true }).waitFor();
      await isolated.getByRole("button", { name: "כל השבוע" }).click();
      await isolated.getByText("103", { exact: true }).waitFor();
    } finally {
      await isolated.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log("PASS nutrition coverage, day preference, goal, zero vs missing and pending-refresh deletion");
  console.log("PASS lazy workout reads, query filters, both cursor pages, retry and stale-result protection");
  console.log("PASS matched sets, muscle totals, strength/walking/swimming navigation, scroll and focus restoration");
  console.log("PASS RTL layout at four viewport sizes and 200% text, safe-area clearance and keyboard controls");
} finally {
  await browser?.close();
  await server.close();
}
