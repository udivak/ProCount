import { exerciseName } from "../lib/workout-reading.js";
import { useEffect, useRef, useState } from "react";
import WorkoutExerciseFields, { blankExercise } from "./WorkoutExerciseFields.jsx";

const dialogStyle = { width: "min(456px, calc(100% - 24px))", maxHeight: "calc(100dvh - 32px)", boxSizing: "border-box", border: "1px solid #315747", borderRadius: 18, background: "#111512", color: "#f4f7f6", padding: 16, overflowY: "auto" };
const button = { minHeight: 44, border: "1px solid #39e6b2", borderRadius: 12, background: "#39e6b2", color: "#03120d", font: "800 14px Heebo, sans-serif", padding: "8px 12px", cursor: "pointer" };
const quiet = { ...button, background: "#17231e", color: "#8ff0ce", borderColor: "#315747" };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 15px Heebo, sans-serif", padding: "8px 10px" };
const errors = {
  workout_not_editable: "האימון כבר לא פתוח להוספת תרגילים. פתח אותו מחדש כדי לראות את מצבו.",
  exercise_already_added: "התרגיל כבר קיים באימון.",
  exercise_unavailable: "התרגיל כבר לא זמין בקטלוג. בחר תרגיל אחר.",
  invalid_exercise: "בדוק את שם התרגיל ואת קבוצת השרירים.",
  exercise_conflict: "הבקשה התנגשה עם שינוי אחר. סגור את החלון ופתח את האימון מחדש.",
};

export default function AddWorkoutExercise({ sessionId, sessionExercises, onChoose, catalog, onAdd, onAdded, onClose }) {
  const taken = new Set(sessionExercises.map((item) => item.exercise_id));
  const available = catalog.filter((exercise) => !exercise.archived_at && !taken.has(exercise.id));
  const [mode, setMode] = useState(() => available.length ? "existing" : "new");
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState(blankExercise);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const attempt = useRef(null);
  const lock = useRef(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  const change = (update) => {
    attempt.current = null;
    setError("");
    update();
  };
  const submit = async (event) => {
    event.preventDefault();
    if (lock.current) return;
    if (!attempt.current) {
      if (mode === "new" && (!draft.name.trim() || !draft.muscle_group.trim())) {
        setError("צריך שם תרגיל וקבוצת שרירים.");
        return;
      }
      if (mode === "existing" && !available.some((exercise) => exercise.id === selectedId)) {
        setError("בחר תרגיל מהקטלוג.");
        return;
      }
      const { id, ...fields } = draft;
      attempt.current = { sessionId, itemId: crypto.randomUUID(), exerciseId: mode === "new" ? id : selectedId,
        newExercise: mode === "new" ? fields : null };
    }
    lock.current = true;
    setSaving(true);
    setError("");
    let result;
    try { result = await onAdd(attempt.current); }
    catch (error) { result = { error }; }
    lock.current = false;
    setSaving(false);
    if (result.data?.item && !result.error) {
      onAdded(result.data.item);
      return;
    }
    const message = errors[result.error?.message];
    const unknown = !message && (!result.status || result.status >= 500);
    setUncertain(unknown);
    setError(message || (unknown ? "לא התקבל אישור להוספה. נסה שוב כדי לבדוק את אותה בקשה." : "הוספת התרגיל נכשלה. נסה שוב."));
  };
  const close = () => { if (!lock.current) onClose(); };

  return <dialog ref={dialog} aria-labelledby="add-workout-exercise-title" style={dialogStyle}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <h2 id="add-workout-exercise-title" style={{ marginTop: 0 }}>הוסף תרגיל לאימון</h2>
    {sessionExercises.length > 0 && <details open={!available.length} style={{ marginBottom: 14 }}>
      <summary>כבר באימון ({sessionExercises.length})</summary>
      {sessionExercises.map((item, i) => <button key={item.id} type="button" disabled={saving || uncertain}
        style={{ ...quiet, width: "100%", marginTop: 6, overflowWrap: "anywhere" }} onClick={() => onChoose(item)}>
        עבור לתרגיל {i + 1} · {exerciseName(item)}{item.status === "skipped" && " · דולג, ניתן לבטל דילוג"}
      </button>)}
    </details>}
    <form onSubmit={submit}>
      <fieldset disabled={saving || uncertain} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {[["existing", "מהקטלוג"], ["new", "תרגיל חדש"]].map(([value, label]) =>
            <button key={value} type="button" aria-pressed={mode === value} style={mode === value ? button : quiet}
              onClick={() => change(() => setMode(value))}>{label}</button>)}
        </div>
        {mode === "existing" ? <label style={{ color: "#8a9994", fontSize: 13 }}>
          תרגיל מהקטלוג
          <select style={input} value={selectedId} onChange={(event) => change(() => setSelectedId(event.target.value))}>
            <option value="">בחר תרגיל</option>
            {available.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name} · {exercise.muscle_group}</option>)}
          </select>
          {!available.length && <span style={{ display: "block", marginTop: 6 }}>כל התרגילים הזמינים כבר באימון. אפשר ליצור תרגיל חדש.</span>}
        </label> : <>
          <WorkoutExerciseFields value={draft} onChange={(patch) => change(() => setDraft((old) => ({ ...old, ...patch })))} />
          <p style={{ color: "#a8b2ae", fontSize: 13 }}>התרגיל החדש יישמר גם בקטלוג.</p>
        </>}
      </fieldset>
      {error && <p role="alert" style={{ color: "#fb8b91", fontSize: 13 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button type="submit" disabled={saving || (mode === "existing" && !selectedId)} aria-busy={saving}
          style={{ ...button, opacity: saving || (mode === "existing" && !selectedId) ? .55 : 1 }}>
          {saving ? "מוסיף…" : uncertain ? "נסה שוב" : "הוסף לאימון"}
        </button>
        <button type="button" disabled={saving} style={quiet} onClick={close}>סגור</button>
      </div>
    </form>
  </dialog>;
}
