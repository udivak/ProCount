import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { api, server, html } from "./fixtures/app-server.mjs";
import { userId, uuid } from "./fixtures/trends.mjs";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const session = { id: uuid(500), user_id: userId, revision: 1, status: "in_progress", kind: "strength", template_name: "אימון C", performed_on: "2026-12-13" };
const items = Array.from({ length: 9 }, (_, position) => ({
  id: uuid(600 + position), session_id: session.id, exercise_id: uuid(700 + position), position, revision: 1,
  exercise_name: ["האק סקוואט (hack squat)",,,,,,"פשיטות מרפקים בפולי עליון","כפיפות מרפקים בשיפוע חיובי כנגד משקולות יד"][position] || "תרגיל מספר " + (position + 1),
  notes: position === 6 ? "ערכי הסטים הועתקו מהאפליקציה הקודמת כפי שהוצגו; המאמן לא הגדיר שם יעד. המשקל הועתק ללא המרה." : "הערה אישית",
  muscle_group: position === 6 ? "יד אחורית" : "רגליים", status: "pending", rest_seconds: 60, load_mode: "external",
  target_sets: Array(3).fill({ reps_min: 10, reps_max: 10, load_kg: 40 }),
}));
const rows = [], writes = [], errors = [];
let browser, releaseSave;
let failReadback = false;
try {
  await server.listen();
  const base = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE_PATH });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  page.setDefaultTimeout(3000);
  page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-13T12:00:00+02:00"));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return url.pathname === "/" ?
      route.fulfill({ contentType: "text/html", body: await server.transformIndexHtml("/", html) }) : route.continue();
    if (url.origin !== api) return route.abort();
    const answer = json => route.fulfill({ json });
    const name = url.pathname.split("/").at(-1);
    if (name === "set_workout_action") {
      const p = route.request().postDataJSON();
      const item = items.find(i => i.id === p.p_item_id);
      assert.equal(p.p_item_revision, item.revision++);
      assert.equal(p.p_session_revision, session.revision++);
      item.next_workout_action = p.p_action;
      return answer({ session, item });
    }
    if (name === "workout_previous_action") {
      const params = route.request().postDataJSON();
      if (params.p_before === "2026-11-01") {
        await new Promise(resolve=>setTimeout(resolve,850));
        return answer([]);
      }
      const extra=params.p_exercise_id===items[8].exercise_id ?
        [{set_position:1,performed_on:"2026-11-29",load_kg:null,reps:23,kind:"work"}] : [];
      return answer([...extra,{ next_workout_action: "increase_weight", set_position: 0, performed_on: "2026-11-29", load_kg: 7.5, reps: 12, kind: "work" }]);
    }
    if (name === "rename_workout_exercise") {
      const p = route.request().postDataJSON();
      const item = items.find(i => i.id === p.p_item_id);
      assert.equal(p.p_item_revision, item.revision);
      assert.equal(p.p_session_revision, session.revision);
      item.revision++;
      session.revision++;
      item.display_name_override = p.p_name;
      return route.fulfill({ status: 504, json: {} });
    }
    if (name === "set_workout_exercise_status") {
      const p = route.request().postDataJSON();
      const item = items.find(i => i.id === p.p_id);
      assert.equal(p.p_expected_revision, item.revision);
      item.status = p.p_status;
      item.revision++;
      return route.fulfill({ status: 504, json: {} });
    }
    if (name === "workout_sessions" && route.request().method() === "PATCH") {
      assert.equal(url.searchParams.get("revision"), "eq." + session.revision);
      const patch=route.request().postDataJSON();
      Object.assign(session, patch);
      if (patch.performed_on) return answer([session]);
      return route.fulfill({ status: 504, json: {} });
    }
    if (name === "workout_sessions") return answer([session]);
    if (name === "training_exercises") return answer(items.map(i => ({ ...i, id: i.exercise_id, name: i.exercise_name })));
    if (name === "workout_templates") return answer([{ id: uuid(5), name: "C", kind: "strength" }]);
    if (name === "workout_template_exercises") return answer(items.map(i => ({ ...i, template_id: uuid(5) })));
    if (name === "workout_session_exercises") return answer(items);
    if (name === "workout_sets" && url.searchParams.get("select")?.startsWith("session_exercise_id,"))
      return answer(rows.map(row => ({ ...row, workout_session_exercises: { session_id: session.id } })));
    if (name === "workout_sets" && failReadback) return route.fulfill({ status: 403, json: { message: "offline" } });
    if (name === "workout_sets") return answer(rows.filter(r => ["id","session_exercise_id","position"].every(k =>
      !url.searchParams.has(k) || url.searchParams.get(k) === "eq." + r[k])));
    if (name === "add_workout_session_exercise") errors.push("duplicate add");
    if (name === "save_workout_set") {
      const p = route.request().postDataJSON();
      writes.push(p);
      const row = Object.fromEntries(Object.entries(p).filter(([k]) => k !== "p_expected_revision").map(([k,v]) => [k.slice(2),v]));
      row.revision = p.p_expected_revision + 1;
      const timeout = p.p_reps === 14 && writes.length === 2;
      if (p.p_reps === 19) return route.fulfill({ status: 400, json: { message: "invalid_set", code: "P0001" } });
      if (p.p_reps === 16) await new Promise(resolve => { releaseSave = resolve; });
      if (p.p_expected_revision) {
        const index = rows.findIndex(s => s.id === row.id);
        assert.equal(rows[index].revision, p.p_expected_revision);
        rows[index] = row;
      } else if (!timeout) rows.push(row);
      if (p.p_reps === 17) {
        rows[rows.length - 1] = { ...row, revision: 2, reps: 18 };
        await new Promise(resolve => { releaseSave = resolve; });
      }
      if (p.p_reps === 15) {
        failReadback = true;
        return answer({ ...row, reps: 3 });
      }
      if (timeout || p.p_reps === 13) return route.fulfill({ status: 504, json: { message: "timeout" } });
      return answer(row);
    }
    return answer([]);
  });
  const btn = name => page.getByRole("button", { name, exact: typeof name === "string" });
  const enter = async () => {
    await page.goto(base);
    await btn("אימונים").click();
    await btn(/המשך אימון ·/).click();
  };
  const fill = async reps => {
    await page.getByRole("spinbutton", { name: /ק״ג/ }).fill("0");
    await page.getByRole("spinbutton", { name: /חזרות/ }).fill(String(reps));
  };
  await page.goto(base);
  await btn("אימונים").click();
  const group = page.locator('[data-workout-focus="plan-group"]');
  const planItems = page.locator('[data-workout-focus^="plan-exercise-"]');
  await planItems.first().click();
  const order = await planItems.allTextContents();
  for (const action of ["click", "press", "tap", "press"]) {
    if (action === "press") await group.press("Enter");
    else await group[action]();
    assert.equal(await group.innerText(), action === "press" ? "קבץ לפי שריר" : "הצג לפי סדר התכנית");
    assert.equal(await group.evaluate(b => b === document.activeElement), true);
    assert.equal(await planItems.first().getAttribute("aria-expanded"), "true");
  }
  assert.deepEqual(await planItems.allTextContents(), order);
  const list = page.locator("#active-workout-exercises button");
  await enter();
  await list.first().waitFor();
  assert.equal(await list.count(), 9);
  assert.equal(await page.locator("fieldset").count(), 0);
  await list.nth(8).click();
  await btn(/סט 2 · טרם/).click();
  await btn(/פעם קודמת.*משקל גוף.*23/).click();
  assert.deepEqual(await page.getByRole("spinbutton").evaluateAll(nodes=>nodes.map(n=>n.value)),["","23"]);
  await page.getByText("אפשרויות אימון").click();
  await page.getByLabel("תאריך האימון").fill("2026-11-01");
  await btn("שמור תאריך").click();
  await btn("שמור תאריך").waitFor({state:"hidden"});
  assert.equal(await btn(/פעם קודמת/).count(),0,"cannot copy future sets during history refresh");
  await page.getByLabel("תאריך האימון").fill("2026-12-13");
  await btn("שמור תאריך").click();
  await btn(/פעם קודמת.*23/).waitFor();
  await btn("חזרה לרשימת התרגילים").click();
  await page.getByText("אפשרויות אימון").click();
  for (const i of [6,7]) {
    await page.getByText("אפשרויות אימון").click();
    await btn("+ הוסף תרגיל").click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp("עבור לתרגיל .*" + items[i].exercise_name) }).click();
    await page.getByRole("strong").filter({ hasText: items[i].exercise_name }).waitFor();
    await btn("חזרה לרשימת התרגילים").click();
    await page.getByText("אפשרויות אימון").click();
    assert.equal(await list.count(), 9);
  }
  await list.nth(1).click();
  await page.getByText(/באימון הזה להעלות משקל/).first().waitFor();
  const up = btn("↑ להעלות משקל");
  const down = btn("↓ להוריד משקל");
  await up.click();
  await page.locator('button[aria-pressed="true"]').filter({ hasText: "להעלות" }).waitFor();
  await btn("חזרה לרשימת התרגילים").click();
  await enter();
  await list.nth(1).filter({ hasText: "באימון הזה להעלות משקל" }).click();
  assert.equal(await up.getAttribute("aria-pressed"), "true");
  await btn("אפשרויות הורדה").click();
  await btn("↓ להפחית חזרות").click();
  await page.waitForFunction(() => document.querySelectorAll("button[aria-pressed=true]").length >= 2);
  await btn("הסתרת אפשרויות").click();
  await page.getByText("להעלות משקל · להפחית חזרות", { exact: true }).waitFor();
  await btn("אפשרויות הורדה").click();
  await down.click();
  await page.locator('button[aria-pressed="true"]').filter({ hasText: "להוריד" }).waitFor();
  await down.click();
  await page.locator('button[aria-pressed="true"]').filter({ hasText: "להוריד" }).waitFor({ state: "hidden" });
  assert.equal(await btn("↓ להפחית חזרות").getAttribute("aria-pressed"), "true");
  await fill(8);
  await btn("חזרה לרשימת התרגילים").click();
  await list.nth(6).click();
  await page.locator("fieldset:last-of-type legend").waitFor();
  assert.equal(await page.locator("[aria-label^='בחירת סט'] button").count(), 3);
  await btn(/סט 3 · טרם/).click();
  await fill(6);
  await btn(/סט 1 · טרם/).click();
  await page.getByText(/משכו את ידית הפולי/).waitFor();
  assert.equal(await page.getByText(/ערכי הסטים הועתקו/).isVisible(), false);
  await page.getByText("פרטי ייבוא").click();
  assert.equal(await page.getByText(/ערכי הסטים הועתקו/).isVisible(), true);
  await page.setViewportSize({ width: 375, height: 667 });
  assert.equal(await page.locator("fieldset input[placeholder]").count(), 0);
  assert.doesNotMatch(await page.locator("fieldset:last-of-type").innerText(), /מתוכנן|העתק כהצעה/);
  await page.getByText("פרטי סט").click();
  await page.getByLabel("סוג סט").selectOption("warmup");
  await page.getByLabel("הערה לסט").fill("להשאיר");
  await btn(/פעם קודמת.*29.*11.*7.5.*12/).click();
  assert.equal(await page.getByLabel("סוג סט").inputValue(), "warmup");
  assert.equal(await page.getByLabel("הערה לסט").inputValue(), "להשאיר");
  await page.getByLabel("סוג סט").selectOption("work");
  await page.getByText("פרטי סט").click();
  assert.deepEqual(await page.getByRole("spinbutton").evaluateAll(nodes => nodes.map(n => n.value)), ["7.5","12"]);
  assert.equal(writes.length, 0);
  await fill(13);
  await btn("שמור סט").scrollIntoViewIfNeeded();
  await btn("שמור סט").evaluate(b => { b.click(); b.click(); });
  await page.getByRole("timer").waitFor();
  await page.waitForFunction(()=>document.body.innerText.includes("סט 1 נשמר"));
  const visibleAtRest = locator => locator.evaluate(el=>{
    const box = el.getBoundingClientRect();
    const bounds = el.closest(".app-scroll").getBoundingClientRect();
    return box.top >= bounds.top && box.bottom <= bounds.bottom;
  });
  assert(await visibleAtRest(up), "progression buttons should be visible after saving");
  assert(await visibleAtRest(page.getByRole("timer")), "rest timer should be visible with controls");
  await btn("אפשרויות הורדה").click();
  await page.evaluate(() => {
    for (const name of ["להעלות משקל", "להפחית חזרות"])
      [...document.querySelectorAll("button")].find(b => b.textContent.includes(name)).click();
  });
  await page.getByText("להעלות משקל · להפחית חזרות", {exact:true}).waitFor();
  await page.waitForFunction(() => !document.querySelector("button[data-workout-back]").disabled);
  assert.equal(items[6].next_workout_action, "increase_weight_fewer_reps");
  if (process.env.WORKOUT_PREVIEW) {
    await up.evaluate(el=>el.closest("section").parentElement.scrollIntoView());
    await page.screenshot({path:process.env.WORKOUT_PREVIEW});
  }
  await page.getByRole("timer").waitFor();
  const overlaps = await page.evaluate(() => {
    const notice = [...document.querySelectorAll('[role="status"]')].find(n => n.innerText.includes("סט 1 נשמר")).getBoundingClientRect();
    return [...document.querySelectorAll("button")].filter(b => {
      const r = b.getBoundingClientRect();
      return r.width && r.bottom > notice.top && r.top < notice.bottom && r.left < notice.right && r.right > notice.left;
    }).map(b => b.innerText);
  });
  assert.deepEqual(overlaps, []);
  assert.equal(writes.length, 1);
  assert.equal(rows.length, 1);
  assert.match(await page.locator("body").innerText(), /פשיטות מרפקים בפולי עליון .*סט 1 נשמר/);
  assert.equal(await page.getByText("לא נשמר").count(), 0);
  assert.equal(rows[0].session_exercise_id, items[6].id);
  assert.match(await page.locator("fieldset:last-of-type legend").innerText(), /סט 2/);
  assert.equal(await btn(/פעם קודמת/).count(), 0);
  await btn(/כמו הסט הקודם היום.*13/).click();
  assert.equal(await page.getByRole("spinbutton").last().inputValue(), "13");
  assert.equal(writes.length, 1);
  await btn("חזרה לרשימת התרגילים").click();
  assert.equal(await list.nth(6).evaluate(el => document.activeElement === el), true);
  assert.equal(await page.getByRole("spinbutton").count(), 0);
  const savedTop = await page.locator(".app-scroll").evaluate(e => e.scrollTop);
  await enter();
  await list.nth(6).filter({ hasText: "באימון הזה" }).waitFor();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await list.nth(6).evaluate(el => document.activeElement === el), true);
  assert.ok(Math.abs(await page.locator(".app-scroll").evaluate(e => e.scrollTop) - savedTop) <= 2);
  await list.nth(6).click();
  await btn(/סט 2 · טיוטה/).click();
  for (const [width,height] of [[320,568],[375,667],[390,844],[667,320],[390,844]]) {
    await page.setViewportSize({ width, height });
    const metrics = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      return {
        overflow: Math.max(...[document.documentElement, ...document.querySelectorAll(".app,.app-scroll,section,fieldset,[aria-current],input[type=number]")]
          .filter(e => e.clientWidth).map(e => e.scrollWidth - e.clientWidth)),
        gap: Math.abs(rect(".app").bottom - rect(".bottom-nav").bottom),
      };
    });
    assert.ok(metrics.overflow <= 1 && metrics.gap <= 1, JSON.stringify({ width, height, metrics }));
    assert.match(await page.getByRole("timer").innerText(), /1:00/);
  }
  await btn("המשך עכשיו").click();
  await fill(14);
  await btn("שמור סט").click();
  await page.getByText(/סט 2 עדיין לא אומת/).waitFor();
  await enter();
  await btn("בדוק שוב").click();
  assert.equal(writes.length, 2);
  await btn("נסה שוב").click();
  await page.getByText(/סט 2 נשמר/).waitFor();
  assert.deepEqual(writes[1], writes[2]);
  assert.equal(rows.length, 2);
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "6");
  await btn("+ הוסף סט").click();
  await btn("+ הוסף סט").click();
  assert.equal(await page.locator("[aria-label^='בחירת סט'] button").count(), 4);
  await btn(/סט 3 · טיוטה/).click();
  await fill(11);
  rows.push({ ...rows[1], id: uuid(888), position: 2, reps: 9 });
  await enter();
  await page.getByText(/השתנה מאז/).waitFor();
  await btn("החל טיוטה לעריכה").click();
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "11");
  assert.equal(writes.length, 3);
  await btn("ערוך שם באימון הזה").click();
  await page.getByLabel("שם באימון הזה", { exact: true }).fill("  כינוי אישי  ");
  await btn("שמור שם").click();
  await page.getByRole("strong").filter({ hasText: "כינוי אישי" }).waitFor();
  await enter();
  await page.getByRole("strong").filter({ hasText: "כינוי אישי" }).waitFor();
  await page.getByText(/משכו את ידית הפולי/).waitFor();
  assert.equal(items[6].display_name_override, "כינוי אישי");
  assert.equal(items[6].exercise_name, "פשיטות מרפקים בפולי עליון");
  await btn("דלג על התרגיל").click();
  await list.nth(6).waitFor();
  assert.match(await list.nth(6).innerText(), /דולג/);
  await list.nth(6).click();
  await btn("בטל דילוג").click();
  await btn("דלג על התרגיל").waitFor();
  assert.equal(items[6].revision, 6); // Two progression writes, rename, skip and undo.
  await btn("חזרה לרשימת התרגילים").click();
  await list.nth(3).click();
  await page.clock.setFixedTime(new Date("2026-12-13T12:01:00+02:00"));
  await fill(15);
  await btn("שמור סט").click();
  await btn("בדוק שוב").waitFor();
  assert.equal(await page.getByRole("timer").count(), 0);
  failReadback = false;
  await page.clock.setFixedTime(new Date("2026-12-13T12:01:15+02:00"));
  await enter();
  await btn(/סט 1 · נשמר/).waitFor();
  assert.match(await page.getByRole("timer").innerText(), /0:45/);
  assert.equal(writes.length, 4);
  await btn(/סט 2 · טרם/).click();
  await fill(16);
  await btn("שמור סט").click();
  await btn("שומר…").waitFor();
  assert.equal(await btn("דלג על התרגיל").isEnabled(), false);
  await btn("חזרה לרשימת התרגילים").click();
  await list.nth(7).click();
  await fill(12);
  releaseSave();
  await page.getByText(/אימון פתוח · 5\/27/).waitFor();
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "12");
  await page.getByRole("strong").filter({ hasText: items[7].exercise_name }).waitFor();
  await fill(17);
  await btn("שמור סט").click();
  await btn("שומר…").waitFor();
  await btn("היום").click();
  await btn("אימונים").click();
  await btn(/המשך אימון ·/).click();
  await btn("שומר…").waitFor();
  releaseSave();
  await page.getByText(/השתנה מאז/).waitFor();
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "17");
  await btn("טען מהשרת").click();
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "18");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith("workout-draft:")) throw new DOMException("Quota full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await fill(19);
  await page.getByText(/טיוטה זמנית בלבד/).waitFor();
  await btn("עדכן סט").click();
  await page.getByRole("alert").filter({ hasText: /סט 1 לא נשמר/ }).waitFor();
  await btn("חזרה לרשימת התרגילים").click();
  assert.match(await list.nth(7).innerText(), /טיוטה זמנית/);
  await list.nth(7).click();
  await btn(/סט 2 · טרם/).click();
  await btn(/סט 1 · לא נשמר/).click();
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "19");
  await fill(20);
  await btn("עדכן סט").click();
  await page.getByText(/סט 1 עודכן/).waitFor();
  assert.equal(rows.length, 6);
  assert.equal(rows.at(-1).revision, 3);
  assert.equal(await page.getByRole("spinbutton", { name: /חזרות/ }).inputValue(), "20");
  await page.getByText("אפשרויות אימון").click();
  await btn("סיים אימון חלקי").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "סיים אימון חלקי" }).click();
  await page.getByText("האימון נשמר", { exact: true }).first().waitFor();
  assert.equal(session.status, "completed");
  await page.locator(`[data-workout-focus="history-${session.id}"]`).click();
  await btn(/כינוי אישי/).click();
  await page.getByRole("table", { name: /כינוי אישי/ }).waitFor();
  await page.getByText("פעולות", { exact: true }).click();
  await btn("עריכת אימון").click();
  await btn("חזרה לפרטי האימון").waitFor();
  assert.equal(await btn("ערוך שם באימון הזה").count(), 0);
  await btn("חזרה לפרטי האימון").click();
  await btn(/כינוי אישי/).waitFor();
  session.status = "cancelled";
  await page.reload();
  await btn("אימונים").click();
  await page.getByRole("region", { name: "פרטי אימון כוח" }).waitFor();
  assert.equal(await page.getByText("פעולות", { exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log("Workout session passed");
} finally {
  await browser?.close();
  await server.close();
}
