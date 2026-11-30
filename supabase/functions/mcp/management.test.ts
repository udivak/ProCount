import { deepStrictEqual } from "node:assert/strict";
import { registerManagementTools, schemas } from "./management.ts";
import { createMcpHandler, McpServer } from "npm:@modelcontextprotocol/server@2.3.1";
const id = "11111111-1111-4111-8111-111111111111";
const assert = (value: boolean) => { if (!value) throw new Error("assertion failed"); };
Deno.test("patches require revisions and reject unknown fields and empty mutations", () => {
  assert(!schemas.update_workout_session.safeParse({ request_id: id, session_id: id, expected_revision: 1 }).success);
  assert(!schemas.update_workout_session.safeParse({ request_id: id, session_id: id, notes: "fix" }).success);
  assert(!schemas.update_workout_session.safeParse({ request_id: id, session_id: id, expected_revision: 1, user_id: id, notes: "fix" }).success);
  assert(schemas.update_workout_session.safeParse({ request_id: id, session_id: id, expected_revision: 1, notes: null }).success);
});
Deno.test("set edits need occurrence IDs and revisions, inserts need explicit stable IDs", () => {
  const base = { request_id: id, session_id: id, expected_revision: 2 };
  assert(!schemas.update_workout_session.safeParse({ ...base, sets: [{ id, reps: 8 }] }).success);
  assert(schemas.update_workout_session.safeParse({ ...base, sets: [{ id, expected_revision: 0, session_exercise_id: id, expected_exercise_revision: 2, position: 0, reps: 8, kind: "work", load_kg: 20 }] }).success);
  assert(!schemas.update_workout_session.safeParse({ ...base, sets: [{ id, expected_revision: 1, session_exercise_id: id, expected_exercise_revision: 2, reps: -1 }] }).success);
  assert(!schemas.update_workout_session.safeParse({ ...base, sets: [{ id, expected_revision: 0, session_exercise_id: id, expected_exercise_revision: 2, reps: 8 }] }).success);
  assert(!schemas.update_workout_session.safeParse({ ...base, sets: [{ id, expected_revision: 1, session_exercise_id: id, expected_exercise_revision: 2, remove: true, reps: 8 }] }).success);
});
Deno.test("catalog definitions require complete unit semantics and reject ownership input", () => {
  const exercise = { request_id: id, id, expected_revision: 0, name: "מתח", muscle_group: "גב", load_mode: "bodyweight", weight_basis: "total", reps_basis: "total" };
  assert(schemas.save_exercise.safeParse(exercise).success);
  assert(!schemas.save_exercise.safeParse({ ...exercise, load_mode: "guessed" }).success);
  assert(!schemas.save_exercise.safeParse({ ...exercise, user_id: id }).success);
});

const food = { request_id: id, name: "מולר בוטנים", unit: "גביע 169 גרם", protein_g: 22.139, calories: 224.77 };
Deno.test("create_food accepts per-serving values and rejects invalid or extra fields", () => {
  assert(schemas.create_food.safeParse(food).success);
  for (const patch of [{ unit: " " }, { name: "\u200f" }, { protein_g: -1 }, { calories: Infinity }, { calories: "225" }, { date: "2026-11-10" }]) {
    assert(!schemas.create_food.safeParse({ ...food, ...patch }).success);
  }
});

Deno.test("MCP transport advertises all management tools and dispatches bounded RPC arguments", async () => {
  const calls: unknown[] = [];
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "test", version: "1.2.0" });
    const tool = (name: string, description: string, inputSchema: any, run: any, annotations?: any) =>
      server.registerTool(name, { description, inputSchema, annotations }, async (args: any) => ({ content: [{ type: "text" as const, text: JSON.stringify(await run(args)) }] }));
    registerManagementTools(tool, { rpc: (name: string, args: unknown) => { calls.push({ name, args }); return { data: { saved: true } }; } }, async (r: any) => r.data, { readOnlyHint: false, idempotentHint: true });
    return server;
  });
  const request = async (method: string, params: unknown) => {
    const response = await handler.fetch(new Request("https://example.invalid/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
    const body = await response.text();
    const json = body.startsWith("event:") ? JSON.parse(body.split("\n").find(line => line.startsWith("data: "))!.slice(6)) : JSON.parse(body);
    if (json.error) throw new Error(JSON.stringify(json.error));
    return json.result;
  };
  try {
    const list = await request("tools/list", {});
    assert(list.tools.find((t: any) => t.name === "create_food")?.annotations.destructiveHint === false);
    assert(list.tools.find((t: any) => t.name === "update_workout_session").annotations.destructiveHint === true);
    for (const [name, payload, destructive] of [
      ["add_completed_workout_exercise", { session_id: id, exercise_id: id, expected_revision: 4,
        sets: [{ kind: "work", reps: 10, load_kg: null }, { kind: "work", reps: 10, load_kg: null }] }, false],
      ["delete_food_entry", { entry_id: id, entry_version: "a".repeat(64), confirmed: true }, true],
    ] as const) {
      const advertised = list.tools.find((t: any) => t.name === name);
      if (!advertised) throw new Error(`Missing advertised tool ${name}`);
      assert(advertised.annotations.destructiveHint === destructive);
      assert(advertised.annotations.idempotentHint === true);
      await request("tools/call", { name, arguments: { request_id: id, ...payload } });
      deepStrictEqual(calls.pop(), { name: "connector_write", args: { p_request_id: id, p_action: name, p_payload: payload } });
    }
    await request("tools/call", { name: "get_connector_capabilities", arguments: {} });
    assert(JSON.stringify(calls[0]) === JSON.stringify({ name: "connector_read", args: { p_action: "capabilities", p_payload: {} } }));
    await request("tools/call", { name: "set_workout_session_status", arguments: { request_id: id, session_id: id, expected_revision: 3, status: "cancelled" } });
    assert(JSON.stringify(calls[1]) === JSON.stringify({ name: "connector_write", args: { p_request_id: id, p_action: "set_workout_session_status", p_payload: { session_id: id, expected_revision: 3, status: "cancelled" } } }));
    await request("tools/call", { name: "create_food", arguments: food });
    const { request_id, ...payload } = food;
    assert(JSON.stringify(calls[2]) === JSON.stringify({ name: "connector_write", args: { p_request_id: request_id, p_action: "create_food", p_payload: payload } }));
  } finally { await handler.close(); }
});

Deno.test("journal deletion requires an unmodified version and explicit boolean confirmation", () => {
  const deletion = {request_id: id, entry_id: id, entry_version: "a".repeat(64), confirmed: true};
  assert(schemas.delete_food_entry.safeParse(deletion).success);
  for (const patch of [{confirmed: undefined}, {confirmed: false}, {confirmed: "true"}, {entry_version: undefined},
    {entry_version: "b".repeat(63)}, {food_id: id}, {entry_ids: [id]}]) {
    assert(!schemas.delete_food_entry.safeParse({...deletion,...patch}).success);
  }
});

Deno.test("historical workout additions accept 1–50 actual sets and require a session revision", () => {
  const set = {kind: "work", reps: 10, load_kg: null};
  const addition = {request_id: id, session_id: id, expected_revision: 4, exercise_id: id, sets: [set]};
  assert(schemas.add_completed_workout_exercise.safeParse(addition).success);
  assert(schemas.add_completed_workout_exercise.safeParse({...addition, sets: Array(50).fill(set)}).success);
  for (const patch of [{expected_revision: undefined}, {sets: []}, {sets: Array(51).fill(set)},
    {sets: [{...set, reps: 0}]}, {sets: [{...set, load_kg: -1}]}, {performed_on: "2026-11-29"}]) {
    assert(!schemas.add_completed_workout_exercise.safeParse({...addition,...patch}).success);
  }
});
