// Built PWA, real worker, synthetic account and delivery service. Never contact a Push provider.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, preview } from "vite";
import { userId, uuid } from "./fixtures/trends.mjs";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");
const dir = await mkdtemp(join(tmpdir(), "pc-push-"));
const api = "https://fixture.supabase.co";
process.env.VITE_SUPABASE_URL = api;
process.env.VITE_SUPABASE_ANON_KEY = "fixture-key";
let browser, server, prefs=[], devices=[], tests=0;
try {
  await build({ logLevel:"error", build:{outDir:dir} });
  const workerPath=join(dir,"sw.js");
  const builtWorker=await readFile(workerPath);
  // Simulate an earlier installed app without Push, then update in place.
  await writeFile(workerPath,'self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()))');
  server = await preview({build:{outDir:dir},preview:{host:"127.0.0.1",port:0}});
  const base = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE_PATH});
  const context = await browser.newContext({viewport:{width:390,height:810},permissions:["notifications"]});
  const page = await context.newPage();
  await context.grantPermissions(["notifications"],{origin:base});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  await context.addInitScript(({userId})=>{
    if (location.search.includes("different")) userId=crypto.randomUUID();
    localStorage.setItem("sb-fixture-auth-token",JSON.stringify({access_token:"fixture",refresh_token:"fake",
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:userId,email:"fixture@example.test"}}));
    let active = localStorage.fixturePush === "yes";
    const sub={endpoint:"https://web.push.apple.com/test",toJSON:()=>({keys:{auth:"x",p256dh:"y"}}),
      unsubscribe:async()=>{active=false;localStorage.fixturePush="no";return true}};
    PushManager.prototype.getSubscription=async()=>active?sub:null;
    PushManager.prototype.subscribe=async()=>{active=true;localStorage.fixturePush="yes";return sub};
  },{userId});
  await context.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    if (url.origin===base) return route.continue();
    if (url.origin!==api) return route.abort();
    const name=url.pathname.split("/").pop();
    const answer=json=>route.fulfill({json});
    const body=request.postDataJSON();
    if (name==="workout_templates") return answer([{name:"פול באדי",id:uuid(1)}]);
    if (name==="push_preferences") {
      if (body) prefs=[{...body,user_id:userId}];
      return answer(prefs);
    }
    if (name==="push_devices") {
      if(request.method()==="DELETE") devices=[];
      else if (body) devices=[{...body,id:uuid(2)}];
      return answer(devices);
    }
    if (name==="notifications") {
      if (body.action==="test") { tests++;return answer({outcome:"accepted"}); }
      return answer({publicKey:"BAAA"});
    }
    return answer([]);
  });
  await page.goto(base);
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.evaluate(()=>localStorage.setItem("workout-draft:fixture","keep"));
  await writeFile(workerPath,builtWorker);
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready;
    await reg.update();
    const next=reg.installing || reg.waiting;
    if(next && next.state!=="activated") await new Promise(resolve=>next.addEventListener("statechange",()=>{if(next.state==="activated")resolve()}));
  });
  assert.equal(await page.evaluate(()=>localStorage.getItem("workout-draft:fixture")),"keep");
  const btn=name=>page.getByRole("button",{name,exact:true});
  await btn("הגדרות").click();
  await btn("התראות").click();
  if (process.env.PUSH_PREVIEW) { await page.locator("button[aria-expanded=true]").first().evaluate(el=>el.scrollIntoView()); await page.waitForTimeout(400); await page.screenshot({path:process.env.PUSH_PREVIEW}); }
  const waterToggle=page.getByRole("switch",{name:"שתיית מים"});
  await waterToggle.waitFor();
  assert.equal(await waterToggle.getAttribute("aria-checked"),"true");
  await waterToggle.click();
  assert.equal(await page.getByLabel("שליש מהיעד").count(),0);
  await waterToggle.click();
  await page.getByLabel("שעת סיכום יומי").fill("22:30");
  await page.getByRole("switch",{name:"ארוחת צהריים"}).click();
  await btn("פול באדי · יום שני").click();
  await page.getByLabel("שעת אימון פול באדי").fill("18:30");
  await btn("שמירת הגדרות").click();
  await page.getByText("ההגדרות נשמרו").waitFor();
  assert.equal(prefs[0].settings.lunch,false);
  assert.deepEqual(prefs[0].settings.training[uuid(1)],{days:[1],time:"18:30"});
  await btn("הפעלת התראות במכשיר").click();
  await btn("שליחת התראת בדיקה").click();
  await page.getByText(/נשלחה לבדיקה/).waitFor();
  assert.equal(tests,1);
  const worker=context.serviceWorkers().at(-1);
  await worker.evaluate(()=>self.dispatchEvent(new PushEvent("push",{data:JSON.stringify({target:"water",body:"מים",tag:"test"})})));
  await page.waitForFunction(async()=> (await (await navigator.serviceWorker.ready).getNotifications()).some(n=>n.tag==="test"));
  await btn("חזרה").click();
  await worker.evaluate(async()=>{
    const [notification]=await self.registration.getNotifications();
    self.dispatchEvent(new NotificationEvent("notificationclick",{notification}));
  });
  await page.waitForFunction(()=>document.activeElement.closest(".water-card")!==null);
  await page.goto(base+"/?reminder=lunch");
  assert.equal(await page.locator("#add-meal").inputValue(),"lunch");
  await page.goto(base);
  await btn("הגדרות").click();
  await btn("התראות").click();
  await btn("כיבוי במכשיר").click();
  await btn("הפעלת התראות במכשיר").waitFor();
  assert.equal(devices.length,0);
  assert.equal(await page.getByLabel("שעת סיכום יומי").inputValue(),"22:30");
  await page.setViewportSize({width:320,height:640});
  assert(await page.evaluate(()=>document.querySelector('[role=dialog] .pc-scroll').scrollWidth<=320));
  await btn("חזרה").click();
  await page.evaluate(()=>Object.defineProperty(Notification,"permission",{get:()=>"denied"}));
  await btn("הגדרות").click();
  await btn("התראות").click();
  await page.getByText(/ההתראות חסומות/).waitFor();
  await btn("הפעלת התראות במכשיר").waitFor();
  assert(await btn("הפעלת התראות במכשיר").isDisabled());
  await page.goto(base);
  await btn("הגדרות").click();
  await btn("התראות").click();
  await btn("הפעלת התראות במכשיר").click();
  await btn("כיבוי במכשיר").waitFor();
  await page.goto(base+"/?different");
  await page.waitForFunction(()=>localStorage.fixturePush==="no");
  assert.deepEqual(errors,[]);
  console.log("Notification PWA passed");
} finally {
  await browser?.close();
  server?.httpServer.close();
  await rm(dir,{recursive:true,force:true});
}
