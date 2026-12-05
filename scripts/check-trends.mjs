import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { food, nutrition, otherUserId, rowExercise, sessions, userId, workout, workSet, workSets } from "./fixtures/trends.mjs";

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
        const user = new URLSearchParams(location.search).get("user") || ${JSON.stringify(userId)};
        createRoot(document.getElementById("root")).render(React.createElement(App, {
          key: user, session: { user: { id: user, email: "fixture@example.test" } },
        }));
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
  let training = sessions;
  let sets = workSets;
  let failLaterPage = false;
  let failNutrition = false;
  let delayWorkout = null;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-05T12:00:00+02:00"));
  await page.route("**/*", async (route) => {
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
    if (resource === "entries" && failNutrition) return route.fulfill({ status: 500, json: { message: "fixture" } });
    if (resource === "workout_sets" && failLaterPage && url.searchParams.has("id")) {
      return route.fulfill({ status: 500, json: { message: "fixture page two" } });
    }
    const resources = {
      entries: [...nutrition, food("2026-11-22", 50, 500)], foods: [],
      workout_sessions: training, workout_sets: sets,
      profile: { protein_goal_g: 150, name: "בדיקה" },
      "rpc/connector_clients": [], "rpc/analytics_protein_streak": 0,
    };
    if (!Object.hasOwn(resources, resource)) {
      errors.push(`Unexpected request ${url.pathname}`);
      return route.fulfill({ status: 404, json: {} });
    }
    const rows = resources[resource];
    if (resource === "workout_sessions" && delayWorkout) await delayWorkout;

    if (!Array.isArray(rows)) return route.fulfill({ json: rows });
    return route.fulfill({ json: filterRows(rows, url.searchParams) });
  });
  await page.goto(base + "/trends-fixture");
  await page.getByRole("button", { name: "מגמות", exact: true }).click().catch(error => {
    throw new Error(`Unable to open trends: ${errors.join(", ")}`, { cause: error });
  });
  await page.getByText("109", { exact: true }).waitFor();
  await page.getByText("תיעדת אוכל ב־4 מתוך 5 ימי מעקב").waitFor();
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
  assert.deepEqual(errors, []);
  console.log("PASS nutrition coverage, training filters, pagination, retry and stale-read guard");
} finally {
  await browser?.close();
  await server.close();
}
