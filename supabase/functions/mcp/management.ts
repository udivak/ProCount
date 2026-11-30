import { z } from "npm:zod@4.3.6";
import { normalizeFoodText } from "../../../src/lib/write.js";

const uuid = z.string().uuid();
const revision = z.number().int().positive();
const notes = z.string().max(1000).nullable().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const request = { request_id: uuid.describe("Generate once; reuse the same ID and payload for retries.") };
const actualSet = {
  reps: z.number().int().min(1).max(10000), load_kg: z.number().min(0).max(10000).nullable().optional(),
  kind: z.enum(["work", "warmup"]), note: notes,
};
export const workoutImport = {
  source_system: z.string().trim().min(1).max(80).optional(),
  source_workout_id: z.string().trim().min(1).max(200).optional(),
  expected_template_revision: revision.optional(),
  allow_same_day_session: z.boolean().optional().describe("Only true after verifying this is a distinct second workout on the same day."),
};
export const schemas = {
  create_food: z.strictObject({ ...request,
    name: z.string().trim().max(200).refine(value => normalizeFoodText(value) !== ""),
    unit: z.string().trim().max(100).refine(value => normalizeFoodText(value) !== ""),
    protein_g: z.number().min(0).max(10000).describe("Grams of protein in one stated serving."),
    calories: z.number().min(0).max(100000).describe("Kilocalories in one stated serving."),
  }),
  save_exercise: z.strictObject({ ...request, id: uuid, expected_revision: z.number().int().min(0),
    name: z.string().trim().min(1).max(120), muscle_group: z.string().trim().min(1).max(80),
    equipment: z.string().max(200).nullable().optional(), notes,
    load_mode: z.enum(["external", "bodyweight", "assisted"]), weight_basis: z.enum(["total", "per_hand"]), reps_basis: z.enum(["total", "per_side"]),
  }),
  save_workout_template: z.strictObject({ ...request, id: uuid, expected_revision: z.number().int().min(0),
    name: z.string().trim().min(1).max(80), position: z.number().int().min(0).max(1000), preferred_day: z.number().int().min(0).max(6).nullable(),
    items: z.array(z.strictObject({ exercise_id: uuid, position: z.number().int().min(0).max(1000), rest_seconds: z.number().int().min(0).max(3600), notes,
      target_sets: z.array(z.strictObject({ reps_min: z.number().int().min(1).max(10000), reps_max: z.number().int().min(1).max(10000), load_kg: z.number().min(0).max(10000).nullable().optional() }).refine(s => s.reps_min <= s.reps_max)).min(1).max(20),
    })).min(1).max(50),
  }),
  update_workout_session: z.strictObject({ ...request, session_id: uuid, expected_revision: revision, date: date.optional(), notes,
    allow_same_day_session: z.boolean().optional(),
    exercises: z.array(z.strictObject({ id: uuid, expected_revision: revision, status: z.enum(["completed", "skipped"]) })).min(1).max(50).optional(),
    sets: z.array(z.strictObject({ id: uuid, expected_revision: z.number().int().min(0), session_exercise_id: uuid, expected_exercise_revision: revision,
      position: z.number().int().min(0).max(1000).optional(), remove: z.boolean().optional(),
      reps: actualSet.reps.optional(), load_kg: actualSet.load_kg, kind: actualSet.kind.optional(), note: notes,
    }).refine(s => s.remove ? s.expected_revision > 0 && !["position", "reps", "load_kg", "kind", "note"].some(k => k in s)
      : s.expected_revision > 0 || (s.position !== undefined && s.reps !== undefined && s.kind !== undefined), "New sets require position, reps and kind; removals cannot include edits")).min(1).max(250).optional(),
  }).refine(p => p.date !== undefined || p.notes !== undefined || p.exercises !== undefined || p.sets !== undefined, "No changes supplied"),
  set_workout_session_status: z.strictObject({ ...request, session_id: uuid, expected_revision: revision, status: z.enum(["completed", "cancelled"]), allow_same_day_session: z.boolean().optional() }),
  add_completed_workout_exercise: z.strictObject({ ...request, session_id: uuid, expected_revision: revision,
    exercise_id: uuid, sets: z.array(z.strictObject(actualSet)).min(1).max(50),
  }),
  delete_food_entry: z.strictObject({ ...request, entry_id: uuid,
    entry_version: z.string().regex(/^[a-f0-9]{64}$/).describe("Copy entry_version verbatim from the reviewed journal row."),
    confirmed: z.literal(true).describe("Set only after explicit user confirmation of this exact displayed entry."),
  }),
};

export function registerManagementTools(tool: any, supabase: any, one: any, writeHints: any) {
  const read = (action: string, payload: any = {}) => one(supabase.rpc("connector_read", { p_action: action, p_payload: payload }));
  tool("get_connector_capabilities", "Current MCP version, limits, supported actions and effective permissions for THIS OAuth client. Cannot change permissions.", z.strictObject({}), () => read("capabilities"));
  tool("get_workout_session", "Read one owned workout with exact saved sets, occurrence IDs, row revisions and import source. Call before correcting a workout and after saving to verify.", z.strictObject({ session_id: uuid }), (args: any) => read("session", args));
  tool("get_write_result", "Recover a write result after a timeout using its original request_id. Only this user's current client requests are visible, and current permission is required. Not found means retry the SAME ID and payload.", z.strictObject({ request_id: uuid }), (args: any) => read("result", args));
  const descriptions = {
    create_food: "Save one food to the shared My Foods catalog on explicit user request. Use list_foods to find candidates, but its nutrition is rounded. Submit verified values for one serving so the server can check for an exact match; ask before using estimates. Exact matches are reused; different values for the same name and unit conflict. Requires food_catalog permission. Does not log a meal.",
    save_exercise: "Create (expected_revision=0) or explicitly update an owned exercise. Use list_exercises first; never merge by similar name. Specify actual unit semantics. Requires workout_catalog permission.",
    save_workout_template: "Create (expected_revision=0) or update a strength workout template atomically from existing owned exercise IDs. Fetch get_workout_plan first. Changes affect future sessions only. Requires workout_catalog permission.",
    update_workout_session: "Correct a completed strength workout atomically. Swimming writes are not supported. First read get_workout_session; supply session and affected row revisions. Omitted values are preserved. New sets need stable IDs, expected_revision=0, position, kind and reps. remove=true removes one set with its previous data retained in the result for recovery. Requires workout_edit permission. Never silently overwrite a revision conflict.",
    set_workout_session_status: "Cancel or restore a completed strength workout without permanent deletion. Swimming writes are not supported. Requires workout_edit permission, explicit user intent and the latest session revision. A restored workout counts toward progress again.",
    add_completed_workout_exercise: "Append one existing active catalog exercise and its actual sets to a completed strength workout. Read get_workout_session for the session revision and list_exercises for the catalog ID. Use null load_kg for bodyweight sets without added load. If the exercise already occurs in the session, use update_workout_session on that occurrence. Requires workout_edit permission. The template and completion date stay intact.",
    delete_food_entry: "Permanently delete exactly one food journal entry, with explicit user confirmation. First read get_nutrition with include_entries=true. Show the date, meal, name, saved grams (or say no grams were saved), calories, protein and journal entry ID. For identical rows identify the exact entry ID and wait for the user to confirm that ID. Submit the reviewed entry_version and confirmed=true only after approval. If the row changed, reread it and ask for approval again. Requires meals permission. Water and catalog foods cannot be deleted.",
  };
  for (const [name, schema] of Object.entries(schemas)) {
    tool(name, descriptions[name as keyof typeof descriptions], schema, (args: any) => {
      const { request_id, ...payload } = args;
      return one(supabase.rpc("connector_write", { p_request_id: request_id, p_action: name, p_payload: payload }));
    }, { ...writeHints, destructiveHint: name !== "create_food" && name !== "add_completed_workout_exercise" });
  }
}
