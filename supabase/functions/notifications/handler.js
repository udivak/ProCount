import { israelTime, notificationsDue } from "../../../src/lib/notifications.js";
import { deliver } from "./delivery.js";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (status, data = {}) => Response.json(data, { status, headers });

async function transmit(device, api, ids, message) {
  if (!ids.length) return "duplicate";
  const outcome = await deliver(() => api.send(device, message));
  if (outcome === "expired") await api.remove(device);
  else await Promise.all(ids.map(id => api.finish(id, outcome)));
  return outcome;
}

export async function dispatch(device, api, now = () => new Date()) {
  const slot = israelTime(now());
  const context = await api.context(device, slot);
  if (!context) return "skipped";
  const due = notificationsDue({ ...context, ...slot });
  const current = israelTime(now());
  if (!due.length || slot.date !== current.date || slot.time !== current.time) return "skipped";
  // Claim each rule before composing the message. The eligible subset may change mid-minute.
  const claimed = [];
  const ids = [];
  for (const note of due) {
    const id = await api.claim(device, note.id, slot);
    if (id) {
      claimed.push(note);
      ids.push(id);
    }
  }
  return transmit(device, api, ids, {
    body: claimed.map(n=>n.body).join(" · ").slice(0, 650),
    target: claimed.length === 1 ? claimed[0].target : "today",
    tag: slot.date + "-" + slot.time,
  });
}

export async function handle(req, api) {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(405);
  const input = await req.json().catch(()=>null);
  if (input?.action === "cron") {
    if (!api.secret || req.headers.get("x-push-secret") !== api.secret) return reply(403);
    const results = await Promise.allSettled((await api.devices()).map(d => dispatch(d, api)));
    const failed = results.filter(r => r.status === "rejected" || ["failed","unknown"].includes(r.value)).length;
    return reply(failed ? 502 : 200, { failed });
  }
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return reply(401);
  if (input?.action === "config") return api.publicKey ? reply(200,{publicKey:api.publicKey}) : reply(503);
  if (input?.action !== "test" || typeof input.device !== "string") return reply(400);
  const device = await api.userDevice(auth, input.device);
  if (!device) return reply(403);
  const id = await api.claim(device, "test", israelTime(new Date()));
  const outcome = await transmit(device, api, id ? [id] : [], {
    target:"today", body:"התראת הבדיקה התקבלה בהצלחה", tag:"test",
  });
  return reply(outcome === "accepted" ? 200 : outcome === "duplicate" ? 429 : 502, { outcome });
}
