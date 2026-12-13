import { useEffect, useRef, useState } from "react";
import { parseSet, finishCounts, workoutFocus, targetSetProgress, targetReps, workoutLoadLabel } from "../lib/workout.js";
import { todayLocal } from "../lib/date.js";

import AddWorkoutExercise from "./AddWorkoutExercise.jsx";

const card = { border: "1px solid #27302c", borderRadius: 18, background: "#111512", padding: 16 };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 15px Heebo, sans-serif", padding: "8px 10px" };
const button = { minHeight: 44, border: "1px solid #39e6b2", borderRadius: 12, background: "#39e6b2", color: "#03120d", font: "800 14px Heebo, sans-serif", padding: "8px 12px", cursor: "pointer" };
const quiet = { ...button, background: "#17231e", color: "#8ff0ce", borderColor: "#315747" };
const muted = { color: "#8a9994", fontSize: 12 };

function SetRow({ item, position, target, previous, priorToday, saved, userId, sessionId, onSave, onSaved }) {
  const key = `workout-draft:${userId}:${sessionId}:${item.id}:${position}`;
  const stored = (() => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } })();
  const compatible = stored && stored.baseRevision === (saved?.revision || 0);
  const [draft, setDraft] = useState(compatible ? stored : {
    id: saved?.id || crypto.randomUUID(), load: saved?.load_kg ?? "", reps: saved?.reps ?? "",
    kind: saved?.kind || "work", note: saved?.note || "", baseRevision: saved?.revision || 0,
  });
  const [status, setStatus] = useState(compatible ? "טיוטה מקומית" : saved ? "נשמר" : "טרם הוזן");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const saving = status === "שומר…";
  useEffect(() => { if (compatible) return; if (stored) localStorage.removeItem(key); }, [key]);

  const change = (patch) => {
    if (lock.current) return;
    const next = { ...draft, ...patch, updated: Date.now() };
    setDraft(next);
    localStorage.setItem(key, JSON.stringify(next));
    setStatus("טיוטה מקומית");
    setError("");
  };
  const copy = set => change({ load: set.load_kg ?? "", reps: set.reps, kind: set.kind });
  const save = async () => {
    if (lock.current) return;
    const parsed = parseSet(draft.load, draft.reps, item.load_mode);
    if (!parsed) { setError("הזן חזרות חיוביות ומשקל תקין."); return; }
    lock.current = true;
    setStatus("שומר…");
    setError("");
    let result;
    try {
      result = await onSave({ id: draft.id, session_exercise_id: item.id, position,
        kind: draft.kind, note: draft.note, ...parsed }, saved);
    } catch (error) { result = { error }; }
    lock.current = false;
    if (result.error) {
      setStatus("טיוטה מקומית");
      setError("לא התקבל אישור שמירה. הערכים נשארו בטיוטה. נסה שוב.");
      return;
    }
    localStorage.removeItem(key);
    setStatus("נשמר");
    onSaved(result.data, !!saved);
  };

  return <fieldset disabled={saving} style={{ border: "1px solid #27302c", borderRadius: 12, padding: 10, margin: "12px 0 0", minWidth: 0 }}>
    <legend style={{ color: "#8ff0ce", fontWeight: 700 }}>סט {position + 1}</legend>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
      <label style={muted}>ק״ג{item.load_mode === "assisted" ? " סיוע" : ""}{item.weight_basis === "per_hand" ? " לכל יד" : ""}<input aria-label={`ק״ג${item.load_mode === "assisted" ? " סיוע" : ""}${item.weight_basis === "per_hand" ? " לכל יד" : ""} שבוצעו בסט ${position + 1}`} dir="ltr" type="number" inputMode="decimal" min="0" step="any" placeholder={target?.load_kg == null ? "" : String(target.load_kg)} value={draft.load} onChange={(event) => change({ load: event.target.value })} style={input} /><span style={{ display: "block", marginTop: 4 }}>מתוכנן: <bdi>{target ? workoutLoadLabel(target.load_kg, item.load_mode) : "—"}</bdi></span></label>
      <label style={muted}>חזרות{item.reps_basis === "per_side" ? " לכל צד" : ""}<input aria-label={`חזרות${item.reps_basis === "per_side" ? " לכל צד" : ""} שבוצעו בסט ${position + 1}`} dir="ltr" type="number" inputMode="numeric" min="1" step="1" placeholder={targetReps(target)} value={draft.reps} onChange={(event) => change({ reps: event.target.value })} style={input} /><span style={{ display: "block", marginTop: 4 }}>מתוכנן: <bdi dir="ltr">{targetReps(target)}</bdi></span></label>
    </div>
    {item.load_mode === "bodyweight" && <div style={{ ...muted, marginTop: 6 }}>משקל גוף · אפשר להשאיר את המשקל ריק</div>}
    <div style={{ ...muted, marginTop: 8 }}>פעם קודמת: {previous ? `${previous.load_kg == null ? "משקל גוף" : `${previous.load_kg} ק״ג`} × ${previous.reps}` : "אין תיעוד"}</div>
    {priorToday && <button style={quiet} onClick={() => copy(priorToday)}>כמו הסט הקודם היום</button>}
    {previous && <button style={{ ...quiet, marginTop: 6, fontSize: 12 }} onClick={() => copy(previous)}>העתק כהצעה</button>}
    <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "end" }}>
      <button type="button" style={saving ? { ...button, opacity: .5, cursor: "wait" } : button} disabled={saving} aria-busy={saving} onClick={save}>
        {saving ? "שומר…" : saved ? "עדכן סט" : "שמור סט"}
      </button>
    </div>
    {!saving && <span style={{ ...muted, display: "block", marginTop: 6, color: status === "נשמר" ? "#8ff0ce" : status === "טרם הוזן" ? muted.color : "#e6c56f" }}>{status}</span>}
    <details><summary>פרטי סט</summary>
      <label style={{ ...muted, flex: 1 }}>סוג סט<select style={input} value={draft.kind} onChange={(event) => change({ kind: event.target.value })}><option value="work">עבודה</option><option value="warmup">חימום</option></select></label>
    <label style={{ ...muted, display: "block", marginTop: 8 }}>הערה לסט<input style={input} value={draft.note} onChange={(event) => change({ note: event.target.value })} /></label>
    </details>
    {error && <div role="alert" style={{ color: "#fb8b91", fontSize: 12, marginTop: 6 }}>{error}</div>}
  </fieldset>;
}

export default function WorkoutSession({ data, busy, run, onBack, onFinish, onConfirm, initialExerciseId, backLabel = "חזרה" }) {
  const { session, exercises, sets } = data.detail;
  const [previous, setPrevious] = useState({});
  const prefix = `workout-draft:${data.userId}:${session.id}:`;
  const locationKey = `workout-location:${data.userId}:${session.id}`;
  const drafts = () => Object.keys(localStorage).filter(key => key.startsWith(prefix)).flatMap(key => {
    const [exerciseId, position] = key.slice(prefix.length).split(":");
    try { return [{ ...JSON.parse(localStorage.getItem(key)), exerciseId, position: Number(position) }]; }
    catch { return []; }
  });
  const [focus, setFocus] = useState(() => {
    const initialExercise = exercises.find((exercise) => exercise.id === initialExerciseId);
    if (initialExercise) {
      const initialSet = sets.find((set) => set.session_exercise_id === initialExerciseId);
      return { exerciseId: initialExercise.id, position: initialSet?.position ?? 0 };
    }
    let location;
    try { location = JSON.parse(localStorage.getItem(locationKey)); } catch { /* use draft */ }
    return workoutFocus(exercises, sets, [...drafts(), ...(location ? [location] : [])]);
  });
  const [listOpen, setListOpen] = useState(session.status === "completed" && !initialExerciseId && !focus);
  const select = (next) => {
    setFocus(next);
    setListOpen(false);
    if (!next) { localStorage.removeItem(locationKey); return; }
    const saved = sets.find(set => set.session_exercise_id === next.exerciseId && set.position === next.position);
    localStorage.setItem(locationKey, JSON.stringify({ ...next, baseRevision: saved?.revision || 0, updated: Date.now() }));
  };
  const item = exercises.find(exercise => exercise.id === focus?.exerciseId);
  const currentSets = sets.filter(set => set.session_exercise_id === item?.id);
  const position = focus?.position;
  const saved = currentSets.find(set => set.position === position);
  const chooseExercise = exercise => {
    const next = workoutFocus([exercise], sets, drafts());
    select(next || { exerciseId: exercise.id, position: 0 });
  };
  const [date, setDate] = useState(session.performed_on);
  const [restUntil, setRestUntil] = useState(() => Number(localStorage.getItem(`workout-timer:${data.userId}:${session.id}`)) || 0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [addingExercise, setAddingExercise] = useState(false);

  const [notice, setNotice] = useState(null);
  const [pendingSets, setPendingSets] = useState(0);
  const timerKey = `workout-timer:${data.userId}:${session.id}`;

  useEffect(() => {
    let alive = true;
    Promise.all(exercises.map(async (item) => [item.id, await data.loadPrevious(item.exercise_id, session.performed_on, session.id)]))
      .then((results) => { if (alive) setPrevious(Object.fromEntries(results.map(([id, result]) => [id, result.data || []]))); });
    return () => { alive = false; };
  }, [session.id, session.performed_on, exercises]);
  useEffect(() => {
    if (restUntil <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [restUntil]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timeout);
  }, [notice]);
  const startRest = (seconds) => {
    if (!seconds) return;
    const until = Date.now() + seconds * 1000;
    localStorage.setItem(timerKey, String(until));
    setRestUntil(until);
    setNow(Date.now());
  };
  const remaining = Math.max(0, Math.ceil((restUntil - now) / 1000));
  const progress = finishCounts(exercises, sets);
  const complete = progress.saved === progress.total && progress.skipped === 0;
  const finish = () => complete ? onFinish(false) : onConfirm({
    title: "לסיים את האימון?", body: `${progress.saved} סטי יעד נשמרו, ${progress.remaining} נותרו ו־${progress.skipped} דולגו. טיוטות לא ייכללו בסיכום.`,
    confirmLabel: "סיים אימון חלקי", cancelLabel: "המשך אימון", onConfirm: () => onFinish(true)
  });
  const saveSet = async (values, current) => {
    setNotice(null);
    setPendingSets((count) => count + 1);
    try { return await data.saveSet(values, current); }
    finally { setPendingSets((count) => count - 1); }
  };
  const setSaved = (row, edited) => {
    const duplicate = exercises.filter(e => e.exercise_name === item.exercise_name).length > 1;
    const label = item.exercise_name + (duplicate ? " · תרגיל " + (item.position + 1) : "");
    setNotice({ text: `${label} · סט ${row.position + 1} ${edited ? "עודכן" : "נשמר"}` });
    if (!edited && session.status === "in_progress") startRest(item.rest_seconds);
    const updatedSets = [...sets.filter(set => set.id !== row.id), row];
    select(workoutFocus(exercises, updatedSets, drafts()));
  };
  const exerciseAdded = (item) => {
    setAddingExercise(false);
    select({ exerciseId: item.id, position: 0 });
    setNotice({ text: "התרגיל נוסף לאימון" });
  };
  const saveDate = async () => {
    if (!date || date > todayLocal()) { setError("בחר תאריך תקין שאינו בעתיד."); return; }
    const result = await run(() => data.changeSessionDate(session, date), "התאריך עודכן");
    if (result?.error) setError("לא ניתן לשמור את התאריך.");
  };

  return <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>

    <div style={{ ...card, borderColor: "#315747" }}>
      <div style={{display:"flex", justifyContent:"space-between", alignItems:"center", gap:8}}>
        <strong style={{ fontSize: 22 }}>{session.template_name}</strong><button data-workout-back style={quiet} disabled={busy || pendingSets > 0} onClick={onBack}>{backLabel}</button>
      </div>
      <div style={muted}>{session.status === "cancelled" ? "אימון מבוטל" : session.status === "completed" ? "עריכת אימון שהושלם" : "אימון פתוח"}{session.partial ? " · חלקי" : ""} · {progress.saved}/{progress.total} סטי יעד</div>
      <details><summary>אפשרויות אימון</summary>
      <label style={{ ...muted, display: "block", marginTop: 12 }}>תאריך האימון<input type="date" value={date} max={todayLocal()} onChange={(event) => setDate(event.target.value)} style={input} /></label>
      {date !== session.performed_on && <button style={{ ...quiet, marginTop: 8 }} onClick={saveDate}>שמור תאריך</button>}
      {session.status === "in_progress" && !complete && <button style={quiet} disabled={busy || pendingSets > 0} onClick={finish}>סיים אימון חלקי</button>}
      {session.kind === "strength" && session.status === "in_progress" &&
        <button style={{ ...quiet, display: "block", marginTop: 12 }} disabled={busy || pendingSets > 0} onClick={() => setAddingExercise(true)}>+ הוסף תרגיל</button>}
      </details>
      {session.status === "in_progress" && remaining > 0 && <div role="timer" style={{ color: "#39e6b2", marginTop: 10 }}>מנוחה: {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} <button style={quiet} onClick={() => {localStorage.removeItem(timerKey); setRestUntil(0);}}>המשך עכשיו</button></div>}
    </div>
    {addingExercise && <AddWorkoutExercise sessionId={session.id} sessionExercises={exercises} catalog={data.exercises}
      onAdd={data.addSessionExercise} onAdded={exerciseAdded} onClose={() => setAddingExercise(false)} />}
    <button style={{ ...quiet, textAlign: "start", background: card.background, borderColor: card.border }} aria-expanded={listOpen}
      aria-controls="active-workout-exercises" disabled={pendingSets > 0} onClick={() => setListOpen(!listOpen)}>
      <span aria-hidden="true">{listOpen ? "▾ " : "◂ "}</span>{listOpen ? "הסתר תרגילים" : "בחר תרגיל"}
    </button>
    <div id="active-workout-exercises" hidden={!listOpen}>
    {listOpen && exercises.map(exercise => {
      const progress = targetSetProgress([exercise], sets);
      return <button key={exercise.id} style={{ ...quiet, width: "100%", marginBottom: 6 }} aria-pressed={item?.id === exercise.id} onClick={() => chooseExercise(exercise)}>
        {exercise.exercise_name} · {exercise.status === "skipped" ? "דולג" : progress.saved === progress.total ? "הושלם" : `${progress.saved}/${progress.total}`}
        {item?.id === exercise.id && " · פעיל"}
      </button>;
    })}
    </div>
    {item && <section style={card}>
      <strong style={{ fontSize: 21 }}>{item.exercise_name}</strong>
      {item.notes && <div style={muted}>{item.notes}</div>}
      {session.status !== "cancelled" && item.status !== "skipped" && <SetRow key={`${item.id}-${position}-${saved?.revision || 0}`} item={item} position={position} target={item.target_sets[position]}
        priorToday={currentSets.filter(set => set.position < position).at(-1)} previous={(previous[item.id] || []).find(set => set.set_position === position)} saved={saved} userId={data.userId} sessionId={session.id} onSave={saveSet} onSaved={setSaved} />}
      {currentSets.map(set => <button disabled={pendingSets > 0} key={set.id} style={{ ...quiet, display: "block", width: "100%", marginTop: 6 }} onClick={() => select({exerciseId: item.id, position: set.position})}>
        סט {set.position + 1} · {set.reps} חזרות {set.load_kg != null && `· ${set.load_kg} ק״ג`} · עריכה
      </button>)}
      {session.status !== "cancelled" && <div style={{display:"flex", gap:8, marginTop:10}}>
        {item.status !== "skipped" && <button disabled={pendingSets > 0} style={quiet} onClick={() => select({ exerciseId: item.id, position: Math.max(item.target_sets.length, ...currentSets.map(set => set.position + 1), ...drafts().filter(d => d.exerciseId === item.id).map(d => d.position + 1)) })}>+ הוסף סט</button>}
        <button disabled={busy || pendingSets > 0} style={quiet} onClick={async () => {
          const status = item.status !== "skipped" ? "skipped" : session.status === "in_progress" ? "pending" : "completed";
          const result = await run(() => data.setExerciseStatus(item, status), "עודכן");
          if (result && !result.error) select(workoutFocus(exercises.map(e => e.id === item.id ? {...e, status} : e), sets, drafts()));
        }}>{item.status === "skipped" ? "בטל דילוג" : "דלג על התרגיל"}</button>
      </div>}
    </section>}
    {session.status === "in_progress" && !progress.remaining && <div style={card}>
      <div style={muted}>{progress.saved} סטי יעד נשמרו מתוך {progress.total}. סטים ריקים לא ייספרו.</div>
      <button style={{ ...button, width: "100%", marginTop: 10 }} disabled={busy || pendingSets > 0} onClick={finish}>{complete ? "סיים אימון" : "סיים אימון חלקי"}</button>
    </div>}
    {error && <div role="alert" style={{ color: "#fb8b91" }}>{error}</div>}
    <div role="status" aria-live="polite" aria-atomic="true"
      style={{ position: "absolute", insetInline: 20, bottom: "calc(var(--bottom-nav-height) + 18px)", zIndex: 25, pointerEvents: "none" }}>
      {notice && <div style={{ border: "1px solid #315747", borderRadius: 14, background: "#101918", color: "#9ef2d2", padding: "10px 14px", fontSize: 14, fontWeight: 800 }}>{notice.text}</div>}
    </div>
  </div>;
}
