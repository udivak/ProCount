import { shiftDate, todayLocal } from "./date.js";

export function targetReps(target) {
  if (!target) return "—";
  return target.reps_min === target.reps_max ? String(target.reps_min) : `${target.reps_min}–${target.reps_max}`;
}

export function workoutLoadLabel(load, mode) {
  return load == null ? (mode === "bodyweight" ? "משקל גוף" : "לא הוגדר") : String(load);
}

export function groupExercisesByMuscle(items, getMuscle = (item) => item.muscle_group) {
  const groups = new Map();
  for (const item of items) {
    const name = getMuscle(item)?.trim() || "ללא קבוצת שרירים";
    if (!groups.has(name)) groups.set(name, { name, items: [] });
    groups.get(name).items.push(item);
  }
  return [...groups.values()];
}

export function targetSetProgress(exercises, sets) {
  let saved = 0, total = 0, skipped = 0;
  for (const item of exercises) {
    const count = Math.max(item.target_sets.length, 1);
    total += count;
    if (item.status === "skipped") { skipped++; continue; }
    for (let position = 0; position < count; position++) {
      if (sets.some((set) => set.session_exercise_id === item.id && set.position === position)) saved++;
    }
  }
  return { saved, total, skipped };
}

export function parseSet(load, reps, mode) {
  const count = Number(reps);
  const weight = String(load ?? "").trim() === "" ? null : Number(load);
  if (!Number.isInteger(count) || count < 1 ||
    (weight == null && mode !== "bodyweight") ||
    (weight != null && (!Number.isFinite(weight) || weight < 0))) return null;
  return { load_kg: weight, reps: count };
}

export function confirmsWorkoutSet(row, values, expectedRevision) {
  return Boolean(row && row.id === values.id && row.session_exercise_id === values.session_exercise_id &&
    row.position === values.position && row.kind === values.kind && row.reps === values.reps &&
    (row.note || null) === (values.note || null) &&
    (row.load_kg == null ? null : Number(row.load_kg)) === values.load_kg &&
    Number.isInteger(row.revision) && (expectedRevision ? row.revision === expectedRevision + 1 : row.revision > 0));
}

export function workoutVolume(sets, mode) {
  if (mode !== "external") return null;
  return sets.filter((set) => set.kind === "work" && set.load_kg != null)
    .reduce((sum, set) => sum + Number(set.load_kg) * Number(set.reps), 0);
}

export function progressPoints(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.session_exercise_id;
    if (!groups.has(key)) groups.set(key, { sessionId: row.session_id, date: row.performed_on,
      template: row.template_name, templateId: row.template_id, mode: row.load_mode, sets: [] });
    groups.get(key).sets.push(row);
  }
  return [...groups.values()].map((point) => {
    const work = point.sets.filter((set) => set.kind === "work");
    const heaviest = work.reduce((best, set) => !best || Number(set.load_kg) > Number(best.load_kg) ||
      (set.load_kg === best.load_kg && set.reps > best.reps) ? set : best, null);
    return { ...point, heaviest, volume: workoutVolume(work, point.mode) };
  });
}

export function progressSince(range, today = todayLocal()) {
  return shiftDate(today, range === "month" ? -30 : range === "quarter" ? -90 : -365);
}

export function bestAtLoad(points, load) {
  return points.flatMap((point) => point.sets.filter((set) => set.kind === "work"))
    .filter((set) => String(set.load_kg ?? "") === String(load ?? ""))
    .reduce((best, set) => !best || set.reps > best.reps ? set : best, null);
}

export function workoutFocus(exercises, sets, drafts = []) {
  const ordered = [...exercises].sort((a, b) => a.position - b.position).filter(item => item.status !== "skipped");
  for (const draft of [...drafts].sort((a, b) => (b.updated || 0) - (a.updated || 0))) {
    if (!ordered.some(item => item.id === draft.exerciseId) || !Number.isInteger(draft.position) || draft.position < 0) continue;
    const saved = sets.find(set => set.session_exercise_id === draft.exerciseId && set.position === draft.position);
    if (draft.baseRevision === (saved?.revision || 0)) return { exerciseId: draft.exerciseId, position: draft.position };
  }
  for (const item of ordered) {
    for (let position = 0; position < Math.max(1, item.target_sets.length); position++) {
      if (!sets.some(set => set.session_exercise_id === item.id && set.position === position)) return { exerciseId: item.id, position };
    }
  }
  return null;
}

export function finishCounts(exercises, sets) {
  let total = 0, saved = 0, skipped = 0;
  for (const item of exercises) {
    const count = Math.max(item.target_sets.length, 1);
    const recorded = sets.filter(set => set.session_exercise_id === item.id && set.position < count).length;
    total += count;
    saved += recorded;
    if (item.status === "skipped") skipped += count - recorded;
  }
  return { total, saved, skipped, remaining: total - saved - skipped };
}

export function setOutcome(values, revision, rows, rejected = false) {
  if (rows.length === 1 && confirmsWorkoutSet(rows[0], values, revision)) return "saved";
  const unchanged = revision === 0 ? rows.length === 0 :
    rows.length === 1 && rows[0].id === values.id && rows[0].revision === revision &&
    rows[0].session_exercise_id === values.session_exercise_id && rows[0].position === values.position;
  return unchanged ? rejected ? "failed" : "unknown" : "conflict";
}

export function nextTarget(item, sets, after) {
  const count = Math.max(1, item.target_sets.length);
  const taken = new Set(sets.filter(s => s.session_exercise_id === item.id).map(s => s.position));
  for (let i = 1; i <= count; i++) {
    const position = (Math.min(after, count - 1) + i) % count;
    if (!taken.has(position)) return position;
  }
  return null;
}

export function sessionLocation(items, location) {
  const { view, exerciseId, position, anchor, top } = location || {};
  const list = { view: "list", anchor, top: Number.isFinite(top) && top >= 0 ? top : 0 };
  if ((view && view !== "exercise") || !items.some(e => e.id === exerciseId) ||
    !(Number.isSafeInteger(position) && position >= 0 && position <= 2147483647 ||
      (view === "exercise" && position === null))) return list;
  return { ...list, view: "exercise", exerciseId, position };
}

export function setSlots(item, sets, drafts, selected) {
  const rows = new Map(sets.filter(s => s.session_exercise_id === item.id).map(s => [s.position, s]));
  const local = new Map(drafts.filter(d => d.exerciseId === item.id).map(d => [d.position, d]));
  const planned = item.target_sets.length;
  const positions = new Set([0, ...item.target_sets.keys(), ...rows.keys(), ...local.keys()]);
  const extra = !planned && !rows.has(0) && !local.has(0) ? 0 : Math.max(...positions) + 1;
  if (selected != null) positions.add(selected);
  const slots = [...positions].sort((a,b) => a-b).map(position => {
    const row = rows.get(position), draft = local.get(position);
    const status = draft?.phase === "saving" ? "שומר…" : draft?.attempt ? "ממתין לאימות" :
      draft?.phase === "failed" ? "לא נשמר" : draft?.phase === "conflict" ? "התנגשות" :
      draft ? row ? "עריכה בטיוטה" : "טיוטה" : row ? "נשמר" : "טרם הוזן";
    const label = (row?.kind === "warmup" ? "חימום · " : "") + status;
    return { position, label, row, extra: position >= Math.max(1, planned) };
  });
  return { slots, extra, counts: finishCounts([item], sets) };
}
