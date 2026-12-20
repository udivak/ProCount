import { createClient } from "jsr:@supabase/supabase-js@2";
import { readAll } from "../../../src/lib/pagination.js";
import { isSchedule } from "../../../src/lib/notifications.js";
import { handle } from "./handler.js";
import { sendOnce } from "./delivery.js";

const env = (key: string) => Deno.env.get(key) || "";
const url = env("SUPABASE_URL");
const server = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), {auth:{persistSession:false}});
const vapid = {publicKey:env("VAPID_PUBLIC_KEY"),privateKey:env("VAPID_PRIVATE_KEY"),subject:env("VAPID_SUBJECT")};
type Device = {id:string; user_id:string; endpoint:string; keys:Record<string,string>};
type Slot = {date:string; time:string};
async function checked<T>(query: PromiseLike<{data:T;error:unknown}>) {
  const {data,error} = await query;
  if (error) throw Error("push database request failed");
  return data;
}

const api = {
  secret:env("PUSH_CRON_SECRET"),
  publicKey:vapid.privateKey && vapid.subject && vapid.publicKey,
  devices:()=>readAll(()=>server.from("push_devices").select("*")),
  async userDevice(auth:string,id:string) {
    // Validate the JWT and use the caller's first-party-only device policy.
    const client = createClient(url,env("SUPABASE_ANON_KEY"),{
      global:{headers:{Authorization:auth}},auth:{persistSession:false},
    });
    const {data,error} = await client.auth.getUser(auth.slice(7));
    if (error || !data.user) return null;
    return checked(client.from("push_devices").select("*").eq("user_id",data.user.id).eq("id",id).maybeSingle());
  },
  async context(device:Device,slot:Slot) {
    const uid = device.user_id;
    const prefs = await checked(server.from("push_preferences").select("settings").eq("user_id",uid).maybeSingle());
    const settings = prefs?.settings;
    if (!isSchedule(settings)) return null;
    const training = Object.values(settings.training) as {time:string}[];
    if (!Object.values(settings.times).includes(slot.time) && !training.some(t=>t.time===slot.time)) return null;
    const [profile,entries,sessions,templates] = await Promise.all([
      checked(server.from("profile").select("protein_goal_g,water_goal_ml").eq("user_id",uid).maybeSingle()),
      readAll(()=>server.from("entries").select("id,eaten_on,meal_type,entry_kind,water_ml,protein_g,calories").eq("user_id",uid).eq("eaten_on",slot.date)),
      readAll(()=>server.from("workout_sessions").select("id,template_id,status,performed_on").eq("user_id",uid).eq("performed_on",slot.date)),
      readAll(()=>server.from("workout_templates").select("id,name").eq("user_id",uid).is("archived_at",null)),
    ]);
    return {settings,entries,sessions,templates,goal:profile?.protein_goal_g,waterGoal:profile?.water_goal_ml};
  },
  claim:(d:Device,rule:string,slot:Slot)=>checked(server.rpc("claim_push",{
    p_device:d.id,p_rule:rule,p_day:slot.date,p_time:slot.time,
  })),
  finish:(id:string,outcome:string)=>checked(server.rpc("finish_push",{p_id:id,p_outcome:outcome})),
  remove:(d:Device)=>checked(server.from("push_devices").delete().eq("id",d.id).eq("endpoint",d.endpoint)),
  send:(device:Device,message:object)=>sendOnce(device,message,vapid),
};

Deno.serve(async req=>{
  try { return await handle(req,api); }
  catch { return new Response("Notification service unavailable",{status:503}); }
});
