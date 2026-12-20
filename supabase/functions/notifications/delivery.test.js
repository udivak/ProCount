import { assertEquals, assert } from "jsr:@std/assert";
import webpush from "npm:web-push@3.6.7";
import { deliver, sendOnce } from "./delivery.js";

const vapid = { ...webpush.generateVAPIDKeys(), subject:"mailto:test@example.com" };
const device = {id:"device", endpoint:"https://web.push.apple.com/xyz",
  keys:{p256dh:webpush.generateVAPIDKeys().publicKey,auth:"AQIDBAUGBwgJCgsMDQ4PEA"}};
const notification = {body:"בדיקה",target:"water"};
Deno.test("real Web Push encoding, only allow known push services, no redirects",async()=>{
  let sent=0;
  const fetcher = async (url, request) => {
    sent++;
    assertEquals(request.redirect,"error");
    assertEquals(url,device.endpoint);
    assert(!new TextDecoder().decode(request.body).includes(notification.body));
    return new Response(null,{status:201});
  };
  assertEquals(await sendOnce(device,notification,vapid,fetcher),201);
  for (const endpoint of ["http://web.push.apple.com/x","https://example.org","https://web.push.apple.com.example.org","https://web.push.apple.com:8080/"]) {
    assertEquals(await sendOnce({...device,endpoint},notification,vapid,fetcher),400);
  }
  assertEquals(sent,1);
});
Deno.test("only retry an explicit temporary rejection once, discard expired endpoint",async()=>{
  for (const [statuses,want,calls] of [[[503,201],"accepted",2],[[429,429],"failed",2],[[404],"expired",1],[[410],"expired",1],[[400],"failed",1],[[0],"unknown",1]]) {
    let tries=0;
    const outcome=await deliver(async()=>{const status=statuses[tries++]; if (!status) throw Error(); return status},async()=>{});
    assertEquals(outcome,want);
    assertEquals(tries,calls);
  }
});

import { dispatch, handle } from "./handler.js";
import { defaults } from "../../../src/lib/notifications.js";
Deno.test("test requires signed-in subscription; scheduler requires dedicated secret", async()=>{
  const req=(body,headers={})=>new Request("https://example.org",{method:"POST",headers,body:JSON.stringify(body)});
  const deps={secret:"cron", userDevice:async()=>null};
  assertEquals((await handle(req({action:"test",device:"other"}),deps)).status,401);
  assertEquals((await handle(req({action:"cron"},{"x-push-secret":"bad"}),deps)).status,403);
  assertEquals((await handle(req({action:"cron"}),{secret:""})).status,403);
  assertEquals((await handle(req({action:"test",device:"other"},{authorization:"Bearer other"}),deps)).status,403);
});
Deno.test("parallel ticks combine reminders, recheck settings and skip stale deliveries",async()=>{
  const prefs=defaults(); prefs.times.protein="12:00";
  const now=()=>new Date("2026-12-20T10:00Z");
  let sent=0, message; const claimed=new Set();
  const account={settings:prefs,templates:[],sessions:[],entries:[]};
  const api={context:async()=>account,claim:async(_,rule)=>{if(claimed.has(rule))return null;claimed.add(rule);return rule},
    send:async (d,m)=>{sent++;message=m;return 201},finish:async()=>{},remove:async()=>{}};
  await Promise.all([dispatch(device,api,now),dispatch(device,api,now)]);
  assertEquals(sent,1);
  assert(message.body.includes("חלבון") && message.body.includes("מים"));
  claimed.clear();
  prefs.water=false; prefs.protein=false;
  await dispatch(device,api,now);
  assertEquals(claimed.size,0);
  prefs.water=true;
  let tick=0;
  await dispatch(device,api,()=>tick++===0?now():new Date("2026-12-20T10:02Z"));
  assertEquals(sent,1);
});

Deno.test("changing eligibility during one minute cannot send the same rule twice",async()=>{
  const prefs=defaults(); prefs.times.protein="12:00";
  const now=()=>new Date("2026-12-20T10:00Z");
  const seen=new Set(),messages=[];
  const api={context:async()=>({settings:prefs,templates:[],sessions:[],entries:[]}),
    claim:async(_,rule)=>{if(seen.has(rule))return null;seen.add(rule);return rule},
    send:async(_,m)=>{messages.push(m);return 201},finish:async()=>{}};
  await dispatch(device,api,now);
  prefs.water=false;
  await dispatch(device,api,now);
  assertEquals(messages.length,1);
});
