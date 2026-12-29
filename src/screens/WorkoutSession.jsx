import { directions, toggleDirection } from "../lib/workout-action.js";
import { exerciseName, validAlias } from "../lib/workout-reading.js";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { parseSet, finishCounts, workoutFocus, setSlots, nextTarget, sessionLocation, workoutLoadLabel } from "../lib/workout.js";
import { todayLocal } from "../lib/date.js";

import { exerciseDescription, importNote } from "../lib/exercise-descriptions.js";
import AddWorkoutExercise from "./AddWorkoutExercise.jsx";

const card = { border: "1px solid #27302c", borderRadius: 18, background: "#111512", padding: 16 };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 15px Heebo, sans-serif", padding: "8px 10px" };
const button = { minHeight: 44, border: "1px solid #39e6b2", borderRadius: 12, background: "#39e6b2", color: "#03120d", font: "800 14px Heebo, sans-serif", padding: "8px 12px", cursor: "pointer" };
const quiet = { ...button, background: "#17231e", color: "#8ff0ce", borderColor: "#315747" };
const muted = { color: "#8a9994", fontSize: 12 };

function AliasEditor({ item, session, data, busy, run }) {
  const [name, setName] = useState(null);
  const [warning, setWarning] = useState("");
  const trigger = useRef(null);
  const close = () => {
    setName(null);
    setWarning("");
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const save = async value => {
    const result = await run(() => data.renameExercise(session, item, value), "השם עודכן באימון הזה");
    if (result && !result.error) close();
    else setWarning(result?.error?.message === "stale" ?
      "האימון השתנה. בדוק את השם הנוכחי לפני שמירה חוזרת." : "עדכון השם לא אומת. נסה שוב.");
  };
  if (name === null) return <button ref={trigger} disabled={busy} style={quiet}
    onClick={() => setName(exerciseName(item))}>ערוך שם באימון הזה</button>;
  return <fieldset disabled={busy} style={{ ...card, minWidth: 0 }}>
    <legend>שינוי באימון הזה בלבד</legend>
    <div>שם מקורי · {item.exercise_name}</div>
    <label>שם באימון הזה<input autoFocus style={input} value={name} onChange={e => setName(e.target.value)} /></label>
    {!validAlias(name) && <div role="alert">יש להזין בין 1 ל־120 תווים בשורה אחת</div>}
    {warning && <div role="alert">{warning} השם הנוכחי · {exerciseName(item)}</div>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
      <button style={button} disabled={!validAlias(name) || name.trim() === exerciseName(item)}
        onClick={() => save(name.trim() === item.exercise_name ? null : name.trim())}>שמור שם</button>
      {item.display_name_override && <button style={quiet} onClick={() => save(null)}>חזור לשם המקורי</button>}
      <button style={quiet} onClick={close}>ביטול</button>
    </div>
  </fieldset>;
}

const shortDate = date => date.split("-").slice(1).reverse().join("/");

const actions = [
  ["weight", 1, "להעלות משקל"], ["reps", 1, "להוסיף חזרות"],
  ["weight", -1, "להוריד משקל"], ["reps", -1, "להפחית חזרות"],
];

function selectedActions(pair) {
  return actions.filter(([axis, dir]) => pair?.[axis] === dir);
}

function summary(value) {
  return selectedActions(directions(value)).map(([, , label]) => label).join(" · ");
}

const reminderColors = {
  weight: { ink: "#ffce70", background: "#2a2113", borderColor: "#926f36" },
  reps: { ink: "#c9b3ff", background: "#241d35", borderColor: "#8264b2" },
  both: { background: "linear-gradient(155deg, #262119, #242126, #231e32)", borderColor: "#817586" },
};

function ExerciseRow({ exercise, index, counts, dirty, action, onOpen }) {
  const pair = directions(action);
  const reminders = selectedActions(pair).map(([axis, dir, label]) => ({ axis, dir, label, color: reminderColors[axis] }));
  const colors = reminders.length === 2 ? reminderColors.both : reminders[0]?.color;
  const stripe = reminders.length === 2
    ? `linear-gradient(${reminderColors.weight.ink} 50%, ${reminderColors.reps.ink} 50%)`
    : colors?.ink;
  const mutedColor = colors ? "#e0dfdf" : "#a0b9b0";

  return <button data-workout-focus={`active-${exercise.id}`} onClick={onOpen}
    style={{ ...quiet, position: "relative", overflow: "hidden", display: "grid",
      gridTemplateColumns: "2ch minmax(0, 1fr) auto", alignItems: "center", gap: 8,
      width: "100%", marginBottom: 7, padding: "10px 12px", minHeight: 56, textAlign: "start",
      fontSize: 15, lineHeight: 1.36, overflowWrap: "anywhere",
      ...(colors && { background: colors.background, borderColor: colors.borderColor, color: "#fafafa" }) }}>
    {stripe && <span aria-hidden="true" style={{ position: "absolute", insetBlock: 0, insetInlineStart: 0, width: 4, background: stripe }} />}
    <span style={{ fontSize: 14, fontWeight: 650, color: mutedColor }}>{index + 1}</span>
    <span>
      {exerciseName(exercise)}
      {exercise.status === "skipped" ? ` · דולג (${counts.skipped})` : !counts.remaining && " · הושלם"}
      {dirty.some(d => d.attempt) && " · ממתין לאימות"}
      {dirty.some(d => d.temporary) ? " · טיוטה זמנית בלבד" : dirty.some(d => !d.attempt) && " · טיוטה"}
      {action && !pair && <span style={{ display: "block" }}>יש סימון מגרסה חדשה יותר</span>}
      {colors && <span style={{ display: "flex", flexWrap: "wrap", gap: "3px 13px", marginTop: 6, fontSize: 16 }}>
        {reminders.map(({ axis, dir, label, color }) =>
          <span key={axis} style={{ color: color.ink, order: axis === "weight" ? 0 : 1 }}>
            {dir > 0 ? "↑" : "↓"} {label}
          </span>)}
      </span>}
    </span>
    <span style={{ textAlign: "center", color: "#d2e5de", lineHeight: 1.2 }}>
      <bdi dir="ltr">{counts.saved}/{counts.total}</bdi>
      <span style={{ display: "block", color: mutedColor, fontSize: 11, fontWeight: 550 }}>סטים</span>
    </span>
  </button>;
}

function Reminder({ result }) {
  const source = result?.data?.[0];
  if (!source?.next_workout_action) return null;
  return <span style={{ display: "block", color: "#8ff0ce", margin: "6px 0" }}>
    באימון הזה {summary(source.next_workout_action) || "יש סימון מגרסה חדשה יותר"}
    <span style={{ display: "block", color: "#bfcec8", fontSize: 13 }}>
      סומן באימון הקודם ב־<bdi dir="ltr">{shortDate(source.performed_on)}</bdi>
    </span>
  </span>;
}

function NextWorkout({ session, item, run, data, busy, blocked }) {
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const queue = useRef(null);
  const [pending, setPending] = useState(null);
  const value = saving ? pending : item.next_workout_action ?? null;
  const pair = directions(value);

  const choose = async (axis, dir) => {
    const next = toggleDirection(queue.current ? queue.current.value : value, axis, dir);
    setPending(next);
    if (queue.current) {
      queue.current.value = next;
      return;
    }
    // One revision at a time. A second tap changes the desired pair, even during a write.
    const desired = queue.current = { value: next };
    setSaving(true);
    setFailed(false);
    const result = await run(async () => {
      let parent = session, child = item;
      while ((child.next_workout_action ?? null) !== desired.value) {
        const write = await data.setWorkoutAction(parent, child, desired.value);
        if (write.error) return write;
        child = write.data;
        parent = { ...parent, revision: parent.revision + 1 };
      }
      return { data: child };
    }, "הסימון עודכן", "עדכון הסימון לא אומת");
    queue.current = null;
    setFailed(!result || !!result.error);
    setSaving(false);
  };
  if (!pair) return <p role="alert">יש לעדכן את האפליקציה כדי לערוך את הסימון</p>;
  return <section aria-label="לאימון הבא" style={{ margin: "8px 0 12px", borderBottom: "1px solid #354039", paddingBottom: 10 }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <strong>לאימון הבא</strong>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        style={{ ...quiet, fontSize: 13, background: "transparent", border: 0, textDecoration: "underline" }}>
        {expanded ? "הסתרת אפשרויות" : "אפשרויות הורדה"}
      </button>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      {actions.map(([axis, dir, label]) => {
        if (dir < 0 && !expanded) return null;
        const active = pair[axis] === dir;
        return <button key={label} type="button" disabled={blocked || (busy && !saving)}
          aria-pressed={active} onClick={() => choose(axis, dir)}
          style={{ ...(active ? button : quiet), padding: "8px 4px", minHeight: 50 }}>
          {dir > 0 ? "↑" : "↓"} {label}
        </button>;
      })}
    </div>
    <div role="status" style={{ color: "#9ef2d2", fontSize: 14, marginTop: 6 }}>
      {saving ? "שומר…" : failed ? "עדכון הסימון לא אומת" : summary(value)}
    </div>
  </section>;
}

function SetRow({ item, position, historyError, previous, priorToday, saved, data, stored, onSave, onSaved }) {
  const { session } = data.detail;
  const key = `workout-draft:${data.userId}:${session.id}:${item.id}:${position}`;
  const [id] = useState(() => crypto.randomUUID());
  const draft = stored || { id: saved?.id || id, load: saved?.load_kg ?? "", reps: saved?.reps ?? "",
    kind: saved?.kind || "work", note: saved?.note || "", baseRevision: saved?.revision || 0 };
  const [error, setError] = useState("");
  const saving = draft.phase === "saving";
  const unresolved = !!draft.attempt;
  const conflict = !unresolved && (draft.phase === "conflict" || draft.baseRevision !== (saved?.revision || 0) ||
    (saved && draft.id !== saved.id));
  const status = !stored ? saved ? "נשמר" : "טרם הוזן" :
    (saved ? "עריכה בטיוטה" : "טיוטה") + (draft.temporary ? " זמנית בלבד · תימחק ברענון" : " במכשיר");
  const change = patch => {
    data.writeLocal(key, { ...draft, ...patch, phase: null, updated: Date.now() });
    setError("");
  };
  const copy = (set, today) => change({ load: set.load_kg ?? "", reps: set.reps, ...(today ? { kind: set.kind } : {}) });
  const save = async () => {
    const parsed = parseSet(draft.load, draft.reps, item.load_mode);
    if (!parsed) { setError("הזן חזרות חיוביות ומשקל תקין."); return; }
    setError("");
    const attempt = draft.attempt || { token: crypto.randomUUID(), started: Date.now(), revision: draft.baseRevision,
      rest: session.status === "in_progress" ? item.rest_seconds : 0,
      values: { id: draft.id, session_exercise_id: item.id, position, kind: draft.kind, note: draft.note.trim(), ...parsed } };
    const result = await onSave(key, { ...draft, sessionId: session.id, attempt }, draft.phase === "unknown");
    if (!result.error) onSaved(result.data, !!attempt.revision);
  };

  return <>
    {conflict && <div role="alert">
      סט {position + 1} השתנה מאז שפתחת אותו. בשרת: {saved ? `${saved.reps} חזרות · ${saved.load_kg ?? "משקל גוף"} · ${saved.kind === "work" ? "עבודה" : "חימום"} · ${saved.note || ""}` : "אין סט במיקום זה"}
      <button style={quiet} onClick={() => data.writeLocal(key, null)}>טען מהשרת</button>
      <button style={quiet} onClick={() => change({ id: saved?.id || crypto.randomUUID(), baseRevision: saved?.revision || 0 })}>החל טיוטה לעריכה</button>
    </div>}
    {!saving && unresolved && <div role="alert">סט {position + 1} עדיין לא אומת
      <button style={quiet} onClick={save}>{draft.phase === "retry" ? "נסה שוב" : "בדוק שוב"}</button>
    </div>}
    {draft.phase === "failed" && <div role="alert">{exerciseName(item)} · סט {position + 1} לא נשמר</div>}
  <fieldset disabled={unresolved || conflict} style={{ border: "1px solid #27302c", borderRadius: 12, padding: 10, margin: "12px 0 0", minWidth: 0 }}>
    <legend style={{ color: "#8ff0ce", fontWeight: 700 }}>סט {position + 1}
      {position >= Math.max(1, item.target_sets.length) ? " · נוסף" :
        item.target_sets.length ? ` מתוך ${item.target_sets.length}` : ""}</legend>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
      <label style={muted}>ק״ג{item.load_mode === "assisted" ? " סיוע" : ""}{item.weight_basis === "per_hand" ? " לכל יד" : ""}<input aria-label={`ק״ג${item.load_mode === "assisted" ? " סיוע" : ""}${item.weight_basis === "per_hand" ? " לכל יד" : ""} שבוצעו בסט ${position + 1}`} dir="ltr" type="number" inputMode="decimal" min="0" step="any" value={draft.load} onChange={(event) => change({ load: event.target.value })} style={input} /></label>
      <label style={muted}>חזרות{item.reps_basis === "per_side" ? " לכל צד" : ""}<input aria-label={`חזרות${item.reps_basis === "per_side" ? " לכל צד" : ""} שבוצעו בסט ${position + 1}`} dir="ltr" type="number" inputMode="numeric" min="1" step="1" value={draft.reps} onChange={(event) => change({ reps: event.target.value })} style={input} /></label>
    </div>
    {item.load_mode === "bodyweight" && <div style={{ ...muted, marginTop: 6 }}>משקל גוף · אפשר להשאיר את המשקל ריק</div>}
    {historyError && <div role="alert">טעינת הביצוע הקודם נכשלה</div>}
    {[previous, priorToday].map((set, index) => set && (
      <button key={index} type="button" style={{ ...quiet, width: "100%", marginTop: 8 }} onClick={() => copy(set, index === 1)}>
        {index ? "כמו הסט הקודם היום" : <>העתקת סט · פעם קודמת · <bdi dir="ltr">{shortDate(set.performed_on)}</bdi></>}
        <span style={{ display: "block", color: "#f4f7f6" }}>
          {set.load_kg == null ? "משקל גוף" : <><bdi>{set.load_kg}</bdi> ק״ג</>} × {set.reps} חזרות
        </span>
      </button>
    ))}
    <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "end" }}>
      <button type="button" style={saving ? { ...button, opacity: .5, cursor: "wait" } : button} disabled={saving} aria-busy={saving} onClick={save}>
        {saving ? "שומר…" : saved ? "עדכן סט" : "שמור סט"}
      </button>
    </div>
    {(!saving || draft.temporary) && <span style={{ ...muted, display: "block", marginTop: 6, color: status === "נשמר" ? "#8ff0ce" : status === "טרם הוזן" ? muted.color : "#e6c56f" }}>{status}</span>}
    <details><summary>פרטי סט</summary>
      <label style={{ ...muted, flex: 1 }}>סוג סט<select style={input} value={draft.kind} onChange={(event) => change({ kind: event.target.value })}><option value="work">עבודה</option><option value="warmup">חימום</option></select></label>
    <label style={{ ...muted, display: "block", marginTop: 8 }}>הערה לסט<input style={input} value={draft.note} onChange={(event) => change({ note: event.target.value })} /></label>
    </details>
    {error && <div role="alert" style={{ color: "#fb8b91", fontSize: 12, marginTop: 6 }}>{error}</div>}
  </fieldset></>;
}

export default function WorkoutSession({ scrollRef, data, busy, run, onBack, onFinish, onConfirm, initialExerciseId, backLabel = "חזרה" }) {
  const { session, exercises, sets } = data.detail;
  const [history, setHistory] = useState({});
  const historyKey = JSON.stringify([session.id, session.performed_on, exercises.map(e=>[e.id,e.exercise_id])]);
  const previous = history.key === historyKey ? history.results : {};
  const locationKey = `workout-location:${data.userId}:${session.id}`;
  const drafts = data.sessionDrafts(session.id);
  const [focus, setFocus] = useState(() => {
    if (initialExerciseId) return sessionLocation(exercises, { exerciseId: initialExerciseId,
      position: sets.find(set => set.session_exercise_id === initialExerciseId)?.position ?? 0 });
    return sessionLocation(exercises, data.readLocal(locationKey));
  });
  const listOpen = focus.view === "list";
  const selection = useRef(0);
  const waitingForHistory = listOpen && !!focus.anchor && !previous[focus.anchor];
  const listRef = useRef(null);
  const heading = useRef(null);
  useLayoutEffect(() => {
    if (waitingForHistory) return;
    const scroller = scrollRef.current;
    const target = listOpen ? [...listRef.current.querySelectorAll("button")].find(b =>
      b.dataset.workoutFocus === "active-" + focus.anchor) : heading.current;
    scroller.scrollTop = listOpen ? focus.top : 0;
    if (target || listOpen) {
      const node = target || listRef.current;
      node.focus({ preventScroll: true });
      if (target) node.scrollIntoView({ block: "nearest" });
    }
    return () => { selection.current++; };
  }, [focus.exerciseId, focus.view, scrollRef, waitingForHistory]);
  useEffect(() => {
    if (!listOpen || session.status !== "in_progress") return;
    const scroller = scrollRef.current;
    const remember = () => {
      const active = document.activeElement?.dataset.workoutFocus;
      const anchor = active?.startsWith("active-") ? active.slice(7) : undefined;
      data.writeLocal(locationKey, { view: "list", anchor, top: scroller.scrollTop });
    };
    scroller.addEventListener("scroll", remember);
    return () => scroller.removeEventListener("scroll", remember);
  }, [listOpen, session.status, locationKey, scrollRef]);
  const select = next => {
    selection.current++;
    setNotice(null);
    const location = sessionLocation(next?.added ? [...exercises, next.added] : exercises, next ?
      { ...next, view: "exercise", top: listOpen ? scrollRef.current.scrollTop : focus.top } :
      { view: "list", anchor: focus.exerciseId, top: focus.top });
    setFocus(location);
    if (session.status === "in_progress") data.writeLocal(locationKey, location);
  };
  const item = exercises.find(exercise => exercise.id === focus.exerciseId);
  const currentSets = sets.filter(set => set.session_exercise_id === item?.id);
  const position = focus?.position;
  const saved = currentSets.find(set => set.position === position);
  const selector = item && setSlots(item, sets, drafts, position);
  const chooseExercise = exercise => {
    const next = workoutFocus([exercise], sets, drafts);
    select(next || { exerciseId: exercise.id, position: null });
  };
  const [date, setDate] = useState(session.performed_on);
  const timerKey = `workout-timer:${data.userId}:${session.id}`;
  const timer = data.readLocal(timerKey);
  const restUntil = typeof timer === "number" ? timer : timer?.until || 0;
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [addingExercise, setAddingExercise] = useState(false);

  const [notice, setNotice] = useState(null);
  const noticeRef = useRef(null);
  const pendingSets = drafts.filter(d => d.attempt).length;
  useEffect(() => {
    let alive = true;

    Promise.all(exercises.map(async item => {
      try { return [item.id, await data.loadPrevious(item.exercise_id, session.performed_on, session.id)]; }
      catch (error) { return [item.id, { error }]; }
    }))
      .then((results) => { if (alive) setHistory({key:historyKey, results:Object.fromEntries(results)}); });
    return () => { alive = false; };
  }, [historyKey]);
  useEffect(() => {
    setNow(Date.now());
    if (restUntil <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [restUntil]);
  useEffect(() => {
    if (!notice) return;
    if (notice.rest) heading.current?.scrollIntoView({ block: "start" });
    else noticeRef.current?.scrollIntoView({ block: "nearest" });
    const timeout = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timeout);
  }, [notice]);
  const remaining = Math.max(0, Math.ceil((restUntil - now) / 1000));
  const restTimer = session.status === "in_progress" && remaining > 0 && <div role="timer" style={{ color: "#39e6b2", marginTop: 10 }}>מנוחה: {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")} <button style={quiet} onClick={() => {data.writeLocal(timerKey, { started: Date.now(), until: 0 });}}>המשך עכשיו</button></div>;
  const progress = finishCounts(exercises, sets);
  const complete = progress.saved === progress.total && progress.skipped === 0;
  const finish = () => complete && !drafts.length ? onFinish(false) : onConfirm({
    title: "לסיים את האימון?", body: `${progress.saved} סטי יעד נשמרו, ${progress.remaining} נותרו ו־${progress.skipped} דולגו. טיוטות לא ייכללו בסיכום.`,
    confirmLabel: complete ? "סיים אימון" : "סיים אימון חלקי", cancelLabel: "המשך אימון", onConfirm: () => onFinish(!complete)
  });
  const saveSet = (...args) => {
    setNotice(null);
    return data.saveSet(...args);
  };
  const generation = selection.current;
  const setSaved = (row, edited) => {
    if (selection.current !== generation) return;
    const duplicate = exercises.filter(e => exerciseName(e) === exerciseName(item)).length > 1;
    const label = exerciseName(item) + (duplicate ? " · תרגיל " + (item.position + 1) : "");
    const text = `${label} · סט ${row.position + 1} ${edited ? "עודכן" : "נשמר"}`;

    const updatedSets = [...sets.filter(set => set.id !== row.id), row];
    if (!edited) select({ exerciseId: item.id, position: nextTarget(item, updatedSets, row.position) });
    setNotice({ text, rest: !edited && item.rest_seconds > 0 && session.status === "in_progress" });
  };
  const exerciseAdded = (item) => {
    setAddingExercise(false);
    select({ exerciseId: item.id, position: 0, added: item });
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
        <strong style={{ fontSize: 22 }}>{session.template_name}</strong><button data-workout-back style={quiet} disabled={busy} onClick={item && session.status === "in_progress" ? () => select(null) : onBack}>{item && session.status === "in_progress" ? "לרשימה" : backLabel}</button>
      </div>
      <div style={muted}>{session.status === "cancelled" ? "אימון מבוטל" : session.status === "completed" ? "עריכת אימון שהושלם" : "אימון פתוח"}{session.partial ? " · חלקי" : ""} · {progress.saved}/{progress.total} סטי יעד</div>
      <details><summary>אפשרויות אימון</summary>
      <label style={{ ...muted, display: "block", marginTop: 12 }}>תאריך האימון<input type="date" value={date} max={todayLocal()} onChange={(event) => setDate(event.target.value)} style={input} /></label>
      {date !== session.performed_on && <button style={{ ...quiet, marginTop: 8 }} onClick={saveDate}>שמור תאריך</button>}
      {session.status === "in_progress" && !complete && <button style={quiet} disabled={busy || pendingSets > 0} onClick={finish}>סיים אימון חלקי</button>}
      {session.kind === "strength" && session.status === "in_progress" &&
        <button style={{ ...quiet, display: "block", marginTop: 12 }} disabled={busy || pendingSets > 0} onClick={() => setAddingExercise(true)}>+ הוסף תרגיל</button>}
      </details>
      {listOpen && restTimer}
    </div>
    {addingExercise && <AddWorkoutExercise sessionId={session.id} sessionExercises={exercises} catalog={data.exercises}
      onChoose={exercise => { setAddingExercise(false); chooseExercise(exercise); }} onAdd={data.addSessionExercise} onAdded={exerciseAdded} onClose={() => setAddingExercise(false)} />}
    {!listOpen && <button style={quiet} onClick={() => select(null)}>חזרה לרשימת התרגילים</button>}
    {listOpen && <div id="active-workout-exercises" ref={listRef} tabIndex={-1}>
      {exercises.map((exercise,index) => {
        const counts = finishCounts([exercise], sets);
        const dirty = drafts.filter(d => d.exerciseId === exercise.id);
        return <ExerciseRow key={exercise.id} exercise={exercise} index={index} counts={counts} dirty={dirty}
          action={session.status === "in_progress" ? previous[exercise.id]?.data?.[0]?.next_workout_action : null}
          onOpen={() => chooseExercise(exercise)} />;
      })}
    </div>}
    {item && <section style={{ ...card, overflowWrap: "anywhere" }}>
      <strong ref={heading} tabIndex={-1} style={{ fontSize: 21 }}>{exerciseName(item)}</strong>
      {restTimer}
      {session.status === "in_progress" && session.kind === "strength" && <>
        <Reminder result={previous[item.id]} />
        <NextWorkout key={item.id} session={session} item={item} data={data} run={run}
          busy={busy} blocked={pendingSets > 0} />
      </>}
      <div ref={noticeRef} role="status" aria-atomic="true" style={{ color: "#9ef2d2", fontWeight: 800 }}>
        {notice && <div style={{ marginTop: 10 }}>{notice.text}</div>}
      </div>
      {position == null && <div>{item.status === "skipped" ? "דולג" : "כל מיקומי היעד תועדו"}</div>}
      <p style={{ fontSize: 14, margin: "6px 0" }}>{exerciseDescription(item) || "עדיין אין הסבר לתרגיל הזה"}</p>
      {session.status === "in_progress" && session.kind === "strength" &&
        <AliasEditor key={item.id} item={item} session={session} data={data} busy={busy} run={run} />}
      {item.notes && (importNote(item.notes) ?
        <details style={muted}><summary>פרטי ייבוא</summary><div>{item.notes}</div></details> :
        <div style={{ ...muted, whiteSpace: "pre-wrap" }}><strong>הערות לתרגיל</strong><br />{item.notes}</div>)}
      <div style={muted}>{selector.counts.saved}/{selector.counts.total} מיקומים תועדו · {selector.counts.skipped} דולגו</div>
      <div role="group" aria-label={`בחירת סט · ${exerciseName(item)}`} style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        {selector.slots.map(slot => <button key={slot.position} style={position === slot.position ? button : quiet}
          disabled={item.status === "skipped" || session.status === "cancelled"}
          aria-current={position === slot.position ? "true" : undefined}
          onClick={() => select({ exerciseId: item.id, position: slot.position })}>
          סט {slot.position + 1} · {slot.label}{slot.extra && " · נוסף"}
          {slot.row && <span style={{ display: "block" }}>{slot.row.reps} חזרות · {workoutLoadLabel(slot.row.load_kg, item.load_mode)}{slot.row.load_kg != null && " ק״ג"}</span>}
        </button>)}
      </div>
      {session.status !== "cancelled" && position != null && item.status !== "skipped" && <SetRow key={`${item.id}-${position}-${saved?.revision || 0}`} item={item} position={position} historyError={previous[item.id]?.error}
        priorToday={currentSets.filter(set => set.position !== position).sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "") || a.position - b.position).at(-1)} previous={(previous[item.id]?.data || []).find(set => set.set_position === position)} saved={saved} data={data} stored={drafts.find(d => d.exerciseId === item.id && d.position === position)} onSave={saveSet} onSaved={setSaved} />}
      {session.status !== "cancelled" && <div style={{display:"flex", flexWrap:"wrap", gap:8, marginTop:10}}>
        {item.status !== "skipped" && <button style={quiet} onClick={() => select({ exerciseId: item.id, position: selector.extra })}>+ הוסף סט</button>}
        <button disabled={busy || pendingSets > 0} style={quiet} onClick={async () => {
          const status = item.status !== "skipped" ? "skipped" : session.status === "in_progress" ? "pending" : "completed";
          const result = await run(() => data.setExerciseStatus(item, status), "עודכן");
          if (result && !result.error && generation === selection.current) {
            if (status === "skipped") select(null);
            else chooseExercise({ ...item, status });
          }
        }}>{item.status === "skipped" ? "בטל דילוג" : "דלג על התרגיל"}</button>
      </div>}
    </section>}
    {session.status === "in_progress" && !progress.remaining && <div style={card}>
      <div style={muted}>{progress.saved} סטי יעד נשמרו מתוך {progress.total}. סטים ריקים לא ייספרו.</div>
      <button style={{ ...button, width: "100%", marginTop: 10 }} disabled={busy || pendingSets > 0} onClick={finish}>{complete ? "סיים אימון" : "סיים אימון חלקי"}</button>
    </div>}
    {error && <div role="alert" style={{ color: "#fb8b91" }}>{error}</div>}
  </div>;
}
