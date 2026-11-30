import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash, randomBytes, randomUUID } from "node:crypto";

// Run only on a disposable local Supabase stack with Auth, dynamic OAuth clients and MCP serving.
const {
  PROCOUNT_TEST_DB_URL: dbUrl, PROCOUNT_TEST_API_URL: apiUrl,
  PROCOUNT_TEST_ANON_KEY: anonKey, PROCOUNT_TEST_SERVICE_ROLE_KEY: serviceRoleKey,
} = process.env;
assert.ok(dbUrl && apiUrl && anonKey && serviceRoleKey, "Set all four local PROCOUNT_TEST_* variables");
for (const url of [dbUrl, apiUrl]) {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname), "A local loopback stack is required");
}
const base = new URL(apiUrl).origin;
const authHeaders = token => ({ apikey: anonKey, ...(token && { Authorization: `Bearer ${token}` }) });
async function request(path, { method = "GET", token, data, extra = {}, redirect } = {}) {
  const res = await fetch(base + path, { method, redirect, headers: { ...authHeaders(token), ...extra }, body: data, signal: AbortSignal.timeout(15000) });
  const raw = await res.text();
  if (!res.ok && res.status !== 302 && res.status !== 303)
    throw Error(`${path.split("?")[0]} ${res.status}: ${raw.slice(0, 450)}`);
  return { res, raw };
}
const jsonRequest = async (path, token, body) => JSON.parse((await request(path, {
  method: "POST", token, data: JSON.stringify(body), extra: { "Content-Type": "application/json" },
})).raw);
async function issueOAuth(user) {
  const redirect_uri = "http://127.0.0.1:5184/repair-test-callback";
  const client = await jsonRequest("/auth/v1/oauth/clients/register", null, {
    client_name: "ProCount local repair test", redirect_uris: [redirect_uri],
    token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"],
  });
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(18).toString("base64url");
  const params = new URLSearchParams({
    client_id: client.client_id, redirect_uri, response_type: "code", scope: "openid profile", state,
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const auth = await request(`/auth/v1/oauth/authorize?${params}`, { redirect: "manual" });
  const authorization = new URL(auth.res.headers.get("location"), base).searchParams.get("authorization_id");
  assert.ok(authorization, "Missing local OAuth authorization ID");
  const details = await request(`/auth/v1/oauth/authorizations/${authorization}`, { token: user.token });
  assert.equal(JSON.parse(details.raw).authorization_id, authorization);
  const consent = await jsonRequest(`/auth/v1/oauth/authorizations/${authorization}/consent`, user.token, { action: "approve" });
  const callback = new URL(consent.redirect_url);
  assert.equal(callback.searchParams.get("state"), state);
  const result = await request("/auth/v1/oauth/token", {
    method: "POST", extra: { "Content-Type": "application/x-www-form-urlencoded" },
    data: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id,
      code: callback.searchParams.get("code"), redirect_uri, code_verifier: verifier }),
  });
  const { access_token } = JSON.parse(result.raw);
  const claims = JSON.parse(Buffer.from(access_token.split(".")[1], "base64url").toString());
  assert.equal(claims.client_id, client.client_id);
  assert.equal(claims.sub, user.id);
  return access_token;
}
let messageId = 0;
async function tool(token, name, args) {
  const { raw } = await request("/functions/v1/mcp", {
    method: "POST", token, extra: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    data: JSON.stringify({ jsonrpc: "2.0", id: ++messageId, method: "tools/call", params: { name, arguments: args } }),
  });
  const envelope = JSON.parse(raw.startsWith("{") ? raw : raw.split("\n").find(s => s.startsWith("data: ")).slice(6));
  assert.ok(!envelope.error && !envelope.result?.isError, `${name}: ${JSON.stringify(envelope.error || envelope.result)}`);
  return JSON.parse(envelope.result.content[0].text);
}
const psqlArgs = ["-qXAt", "-v", "ON_ERROR_STOP=1", dbUrl];
const query = sql => execFileSync("psql", psqlArgs, { input: sql, encoding: "utf8", timeout: 8000 }).trim();
const email = `repair-${randomUUID()}@example.com`;
const password = randomBytes(24).toString("hex");
await jsonRequest("/auth/v1/admin/users", serviceRoleKey, {email,password,email_confirm:true});
const { user, access_token } = await jsonRequest("/auth/v1/token?grant_type=password", null, {email,password});
const token = await issueOAuth({id:user.id,token:access_token});
const client = JSON.parse(Buffer.from(token.split(".")[1], "base64url")).client_id;
const template = randomUUID(), exercise = randomUUID(), session = randomUUID(), entry = randomUUID(), twin = randomUUID();
const day = "2026-11-29";

query(`
  insert into public.connector_permissions(user_id,client_id,meals,workouts,workout_edit) values('${user.id}','${client}',true,true,true);
  insert into public.training_exercises(id,user_id,name,muscle_group,load_mode) values('${exercise}','${user.id}','Lower-back extension','back','bodyweight');
  insert into public.workout_templates(id,user_id,name) values('${template}','${user.id}','Test C');
  insert into public.workout_template_exercises(user_id,template_id,exercise_id,position,target_sets)
  values('${user.id}','${template}','${exercise}',0,'[{"reps_min":10,"reps_max":10}]');
  insert into public.workout_sessions(id,user_id,template_id,template_name,performed_on,status,completed_at,revision)
  values('${session}','${user.id}','${template}','Test C','${day}','completed','2026-11-29T18:00:00+00',3);
  insert into public.entries(id,user_id,eaten_on,name,protein_g,calories,source,meal_type)
  values('${entry}','${user.id}','${day}','Local test meal',68.241,363.15,'manual','lunch'),
        ('${twin}','${user.id}','${day}','Local test meal',68.241,363.15,'manual','lunch');
`);
const invoke = (name, args) => tool(token, name, args);
const capabilities = await invoke("get_connector_capabilities",{});
assert.equal(capabilities.version,"1.5.0");
assert.equal(capabilities.permissions.meals,true);
assert.equal(capabilities.permissions.workout_edit,true);
const list = await request("/functions/v1/mcp",{method:"POST",token,
  extra:{"Content-Type":"application/json",Accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-06-18"},
  data:JSON.stringify({jsonrpc:"2.0",id:25,method:"tools/list",params:{}})});
const tools = JSON.parse(list.raw.startsWith("{") ? list.raw : list.raw.split("\n").find(s=>s.startsWith("data: ")).slice(6)).result.tools;
assert.equal(tools.find(t=>t.name==="delete_food_entry").annotations.destructiveHint,true);
assert.equal(tools.find(t=>t.name==="add_completed_workout_exercise").annotations.destructiveHint,false);

async function concurrentTool(name, args, table, rowId) {
  const lock = spawn("psql",psqlArgs,{stdio:["pipe","pipe","inherit"]});
  const closed = new Promise((resolve,reject) => lock.on("exit",code=>code===0 ? resolve() : reject(Error(`lock psql returned ${code}`))));
  const lines = createInterface({input:lock.stdout});
  lock.stdin.write(`begin; set local idle_in_transaction_session_timeout = '12s'; select id from public.${table} where id='${rowId}' for update;\n`);
  let requests;
  let overlap = false;
  try {
    const line = await Promise.race([
      new Promise(resolve => lines.once("line", resolve)),
      closed.then(() => { throw Error("Lock session closed before acquiring its row"); }),
    ]);
    assert.equal(line, rowId);
    requests = Promise.all([invoke(name, args), invoke(name, args)]);
    requests.catch(() => {});
    for (let attempt=0; attempt<100; attempt++) {
      const waiting = query("select count(*) from pg_stat_activity where query like '%connector_write%' and wait_event_type='Lock';");
      if (Number(waiting)>=2) { overlap=true; break; }
      await new Promise(resolve=>setTimeout(resolve,40));
    }
  } finally {
    lock.stdin.end("commit;\n");
    await closed;
  }
  const [first,second] = await requests;
  assert.ok(overlap,`Both ${name} calls did not demonstrably overlap`);
  assert.deepEqual(first,second);
  assert.deepEqual((await invoke("get_write_result",{request_id:args.request_id})).result,first);
  console.log(`PASS ${name}: both HTTP requests held concurrent DB locks, replayed identical result and recovered it`);
  return first;
}
const dates = {from:day,to:day};
const rows = () => invoke("get_nutrition",{...dates,include_entries:true});
const detailed = await rows();
const reviewed = detailed.days[0].meals[0].entries.find(e=>e.id===entry);
assert.match(reviewed.entry_version,/^[a-f0-9]{64}$/);
assert.equal(reviewed.grams,null);
assert.equal(reviewed.protein_g,68.2);
assert.equal(reviewed.calories,363);
assert.notEqual(reviewed.entry_version,detailed.days[0].meals[0].entries.find(e=>e.id===twin).entry_version);
const removal = await concurrentTool("delete_food_entry", {request_id:randomUUID(),entry_id:entry,entry_version:reviewed.entry_version,confirmed:true},"entries",entry);
assert.equal(removal.entry.calories,363.15);
assert.deepEqual((await rows()).days[0].meals[0].entries.map(e=>e.id),[twin]);
console.log("PASS detailed journal: PostgREST returned the exact-row token, and only the confirmed duplicate disappeared");

const result = await concurrentTool("add_completed_workout_exercise",{request_id:randomUUID(),session_id:session,expected_revision:3,exercise_id:exercise,
  sets:[{kind:"work",reps:10,load_kg:null},{kind:"work",reps:10,load_kg:null}]},"workout_sessions",session);
assert.equal(result.session_revision,4);
const repaired = await invoke("get_workout_session",{session_id:session});
assert.equal(repaired.status,"completed");
assert.equal(repaired.completed_at,"2026-11-29T18:00:00+00:00");
assert.deepEqual(repaired.exercises[0].sets.map(s=>[s.reps,s.load_kg]),[[10,null],[10,null]]);
const history = await invoke("list_workout_sessions",dates);
assert.deepEqual(history[0].exercises[0].sets.map(s=>s.id),result.set_ids);
const progress = await invoke("get_exercise_progress",{...dates,exercise_id:exercise});
assert.equal(progress.length, 1);
assert.equal(progress[0].date, day);
assert.deepEqual(progress[0].sets.map(s => s.id), result.set_ids);
console.log("PASS historic workout: one appended occurrence with two sets, preserved completion, observed in workout history");
