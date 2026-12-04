import { useEffect, useRef, useState } from "react";
import { todayLocal } from "../lib/date.js";
import { bestAtLoad, progressPoints, progressSince, groupExercisesByMuscle, targetReps, workoutLoadLabel } from "../lib/workout.js";
import WorkoutSession from "./WorkoutSession.jsx";
import WorkoutMuscleGroups from "./WorkoutMuscleGroups.jsx";
import WorkoutExerciseFields, { blankExercise } from "./WorkoutExerciseFields.jsx";
import SwimmingSession from "./SwimmingSession.jsx";
import SwimmingProgress from "./SwimmingProgress.jsx";
import WalkingSession, { WalkingDetails } from "./WalkingSession.jsx";
import { swimLabel, SWIM_STROKES } from "../lib/swimming.js";
import { walkLabel } from "../lib/walking.js";

const card = { border: "1px solid #27302c", borderRadius: 18, background: "#111512", padding: 16 };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 15px Heebo, sans-serif", padding: "8px 11px" };
const button = { minHeight: 44, border: "1px solid #39e6b2", borderRadius: 12, background: "#39e6b2", color: "#03120d", font: "800 14px Heebo, sans-serif", padding: "8px 13px", cursor: "pointer" };
const quiet = { ...button, background: "#17231e", color: "#8ff0ce", borderColor: "#315747" };
const muted = { color: "#8a9994", fontSize: 13 };
const setCell = { padding: "10px 6px", borderBottom: "1px solid #27302c", textAlign: "center", fontVariantNumeric: "tabular-nums" };
const blankTemplate = (position) => ({ id: crypto.randomUUID(), name: "", position, preferred_day: null, items: [] });
const defaultTargets = () => [{ load_kg: null, reps_min: 8, reps_max: 8 }];

export default function Workouts({ data, onConfirm }) {
  const [view, setView] = useState("plan");
  const [templateId, setTemplateId] = useState("");
  const [exerciseEditor, setExerciseEditor] = useState(null);
  const [templateEditor, setTemplateEditor] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(todayLocal());
  const [page, setPage] = useState(0);
  const [progressExercise, setProgressExercise] = useState("");
  const [progressTemplate, setProgressTemplate] = useState("");
  const [range, setRange] = useState("quarter");
  const [progressKind, setProgressKind] = useState("strength");
  const [swimDetail, setSwimDetail] = useState(null);
  const [swimEditorKey, setSwimEditorKey] = useState(0);
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [swimProgressLoading, setSwimProgressLoading] = useState(false);
  const [swimProgressError, setSwimProgressError] = useState(false);
  const [progressLoad, setProgressLoad] = useState("auto");
  const [weeklyDraft, setWeeklyDraft] = useState(3);
  const [last, setLast] = useState({});
  const lock = useRef(false);
  const pendingSessionId = useRef(null);

  const strengthTemplates = data.templates.filter((t) => t.kind === "strength");
  useEffect(() => { if (!templateId && strengthTemplates[0]) setTemplateId(strengthTemplates[0].id); }, [data.templates, templateId]);
  useEffect(() => { if (!progressExercise && data.exercises[0]) setProgressExercise(data.exercises[0].id); }, [data.exercises, progressExercise]);
  useEffect(() => setWeeklyDraft(data.weeklyGoal), [data.weeklyGoal]);
  useEffect(() => { if (view === "history") { setPage(0); data.loadHistory(0, includeCancelled).then((r) => { if (r.error) setMessage("טעינת ההיסטוריה נכשלה. נסה שוב."); }); } }, [view, includeCancelled]);
  useEffect(() => {
    let active = true;
    if (view === "progress" && progressKind === "swimming") {
      setSwimProgressLoading(true); setSwimProgressError(false);
      data.loadSwimProgress(progressSince(range), todayLocal()).then((r) => { if (active) { setSwimProgressError(!!r.error); setSwimProgressLoading(false); } });
    }
    return () => { active = false; };
  }, [view, progressKind, range]);
  useEffect(() => {
    if (view === "progress" && progressExercise) data.loadProgress(progressExercise, progressSince(range), todayLocal(), progressTemplate || null)
      .then((result) => { if (result.error) setMessage("טעינת ההתקדמות נכשלה. נסה שוב."); });
  }, [view, progressExercise, progressTemplate, range]);
  useEffect(() => { if (view === "progress") data.loadConsistency(); }, [view, data.loadConsistency]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "hidden" || lock.current) return;
      data.loadCatalog();
      if (view === "history") { setPage(0); data.loadHistory(0, includeCancelled); }
      if (view === "progress") {
        data.loadConsistency();
        if (progressKind === "swimming") data.loadSwimProgress(progressSince(range), todayLocal()).then((r) => setSwimProgressError(!!r.error));
        if (progressExercise) data.loadProgress(progressExercise, progressSince(range), todayLocal(), progressTemplate || null);
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [view, progressExercise, progressTemplate, range, progressKind, includeCancelled, data.loadConsistency]);

  const run = async (operation, success = "נשמר") => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await operation();
      if (result?.error) setMessage(result.error.message === "stale" ? "המידע השתנה במקום אחר. רענן ונסה שוב." : "השמירה נכשלה. נסה שוב.");
      else setMessage(success);
      return result;
    } catch {
      setMessage("השמירה נכשלה. נסה שוב.");
      return { error: true };
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const closeEditor = event => {
    if (event.key === "Escape" && !busy && !document.querySelector('[role="alertdialog"]')) {
      setExerciseEditor(null);
      setTemplateEditor(null);
    }
  };
  const editorOpen = !!(exerciseEditor || templateEditor);
  useEffect(() => {
    if (!editorOpen) return;
    const opener = document.activeElement;
    const dialog = document.querySelector("[data-workout-editor]");
    dialog?.querySelector("input, select, button")?.focus();
    return () => opener?.focus();
  }, [editorOpen]);

  const selected = strengthTemplates.find((item) => item.id === templateId) || strengthTemplates[0];
  const selectedItems = data.items.filter((item) => item.template_id === selected?.id).sort((a, b) => a.position - b.position);
  useEffect(() => {
    let alive = true;
    if (view === "plan" && selectedItems.length) Promise.all(selectedItems.map(async (item) => [item.id, await data.loadPrevious(item.exercise_id, todayLocal())]))
      .then((results) => { if (alive) setLast(Object.fromEntries(results.map(([id, result]) => [id, result.data || []]))); });
    return () => { alive = false; };
  }, [view, selected?.id, data.items]);
  const start = async () => {
    if (!selected) return;
    if (!date || date > todayLocal()) { setMessage("בחר תאריך תקין שאינו בעתיד."); return; }
    if (data.open) return openSession(data.open.id);
    const id = pendingSessionId.current || crypto.randomUUID();
    pendingSessionId.current = id;
    const result = await run(() => data.startSession(selected.id, id, date, date !== todayLocal()), "האימון נפתח");
    if (!result?.error) { pendingSessionId.current = null; setView("session"); }
  };
  const openSession = async (id) => {
    const result = await run(() => data.loadSession(id), "");
    if (!result || result.error) return;
    if (result.data.session.kind === "swimming") { setSwimDetail(result.data); setSwimEditorKey((k) => k + 1); setView("swimming"); }
    else if (result.data.session.kind === "walking") setView("walking-detail");
    else setView("session");
  };
  const editTemplate = (template, focusIndex = null) => setTemplateEditor(template ? {
    ...template, items: data.items.filter((item) => item.template_id === template.id).sort((a, b) => a.position - b.position)
      .map((item) => ({ exercise_id: item.exercise_id, target_sets: item.target_sets, rest_seconds: item.rest_seconds, notes: item.notes || "" })),
    current: template, focusIndex,
  } : blankTemplate(data.templates.length));
  const saveTemplate = async () => {
    if (!templateEditor?.name.trim()) { setMessage("צריך לתת שם לאימון."); return; }
    const values = { ...templateEditor, items: templateEditor.items.map((item, index) => ({ ...item, position: index,
      target_sets: item.target_sets.map(({ load_kg, reps_min, reps_max }) => ({ load_kg, reps_min, reps_max })) })) };
    const result = await run(() => data.saveTemplate(values, templateEditor.current), "התכנית נשמרה");
    if (!result?.error) { setTemplateId(values.id); setTemplateEditor(null); }
  };
  const saveExercise = async () => {
    if (!exerciseEditor?.name.trim() || !exerciseEditor?.muscle_group.trim()) { setMessage("צריך שם תרגיל וקבוצת שרירים."); return; }
    const result = await run(() => data.saveExercise(exerciseEditor, exerciseEditor.current), "התרגיל נשמר");
    if (!result?.error) setExerciseEditor(null);
  };
  const updateItem = (index, change) => setTemplateEditor((old) => ({ ...old,
    items: old.items.map((item, i) => i === index ? { ...item, ...change } : item) }));
  const updateTarget = (index, targetIndex, change) => updateItem(index, { target_sets: templateEditor.items[index].target_sets.map((target, i) => i === targetIndex ? { ...target, ...change } : target) });
  const points = progressPoints(data.progress);
  const maxVolume = Math.max(1, ...points.map((point) => point.volume || 0));
  const loads = [...new Set(points.flatMap((point) => point.sets.filter((set) => set.kind === "work").map((set) => set.load_kg == null ? "bodyweight" : String(set.load_kg))))].sort((a, b) => Number(b) - Number(a));
  const chosenLoad = progressLoad === "auto" || !loads.includes(progressLoad) ? loads[0] : progressLoad;
  const bestReps = bestAtLoad(points, chosenLoad === "bodyweight" ? null : chosenLoad);
  const peak = points.map((point) => point.heaviest).filter((set) => set?.load_kg != null).sort((a, b) => Number(b.load_kg) - Number(a.load_kg))[0];

  return <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
    <div role="tablist" aria-label="אימונים" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 5, ...card, padding: 5 }}>
      {[["plan", "תכנית"], ["history", "היסטוריה"], ["progress", "התקדמות"]].map(([key, label]) =>
        <button key={key} role="tab" aria-selected={view === key || (key === "plan" && view === "session")} onClick={() => { setView(key); setMessage(""); }}
          style={{ ...quiet, border: 0, background: view === key || (key === "plan" && view === "session") ? "#1a332b" : "transparent", color: view === key || (key === "plan" && view === "session") ? "#39e6b2" : "#8a9994", paddingInline: 4 }}>{label}</button>)}
    </div>
    {message && <div role="status" style={{ color: message.includes("נכשל") || message.includes("צריך") || message.includes("השתנה") ? "#fb8b91" : "#8ff0ce", fontSize: 13, fontWeight: 700 }}>{message}</div>}
    {data.error && <div role="alert" style={{ ...card, color: "#fb8b91" }}>נתוני האימונים לא נטענו. בדוק את החיבור ואת מיגרציית האימונים. <button style={quiet} onClick={data.loadCatalog}>נסה שוב</button></div>}
    {data.loading && <div role="status" style={muted}>טוען אימונים…</div>}

    {view === "plan" && !data.error && <>
      {data.open && <button disabled={busy} style={button} onClick={() => openSession(data.open.id)}>המשך אימון · {data.open.template_name}
        {data.detail?.session.id === data.open.id && <span> · {data.detail.sets.length} סטים נרשמו</span>}</button>}
      <div style={{ display: "flex", gap: 7, overflowX: "auto" }}>
        {strengthTemplates.map((template) => <button key={template.id} onClick={() => setTemplateId(template.id)} aria-pressed={selected?.id === template.id}
          style={selected?.id === template.id ? button : quiet}>{template.name}</button>)}
        <button style={quiet} onClick={() => editTemplate(null)}>+ אימון</button>
      </div>
      {selected && <>
        <div style={{ ...card, borderColor: "#315747" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}><div><strong style={{ fontSize: 20 }}>{selected.name}</strong><div style={muted}>{selectedItems.length} תרגילים · צפייה אינה מתחילה אימון</div></div><button style={quiet} onClick={() => editTemplate(selected)}>ערוך</button></div>
          {!data.open && <label style={{ ...muted, display: "block", marginTop: 16 }}>תאריך האימון<input type="date" value={date} onChange={(event) => setDate(event.target.value)} max={todayLocal()} style={{ ...input, marginTop: 5 }} /></label>}
          {!data.open && <button style={{ ...button, width: "100%", marginTop: 10 }} disabled={busy || !date || !selectedItems.length} onClick={start}>התחל אימון</button>}
        </div>
      </>}
      <button disabled={busy} style={{ ...card, borderColor: "#315747", color: "#f4f7f6", textAlign: "right", cursor: "pointer", minHeight: 92, fontFamily: "Heebo, sans-serif" }} onClick={() => { setSwimDetail(null); setSwimEditorKey((k) => k + 1); setView("swimming"); }}>
        <strong style={{ color: "#39e6b2", fontSize: 22 }}>שחייה בבריכה</strong><div style={{ ...muted, marginTop: 4 }}>תיעוד אחרי האימון · זמן, מרחק וסגנון</div>
      </button>
      <button disabled={busy} style={{ ...card, borderColor: "#315747", textAlign: "right", cursor: "pointer", minHeight: 66, fontFamily: "Heebo, sans-serif" }}
        onClick={() => { setMessage(""); setView("walking"); }}>
        <strong style={{ color: "#39e6b2", fontSize: 22 }}>הליכה</strong>
      </button>
      {selected ? <WorkoutMuscleGroups key={selected.id} groups={groupExercisesByMuscle(selectedItems, (item) => data.exercises.find((exercise) => exercise.id === item.exercise_id)?.muscle_group)}
          renderHeading={(item) => <span>{data.exercises.find((exercise) => exercise.id === item.exercise_id)?.name || "תרגיל בארכיון"}</span>}
          renderExercise={(item) => {
          const exercise = data.exercises.find((entry) => entry.id === item.exercise_id);
          const prior = last[item.id];
          return <div><div style={muted}>{item.target_sets.length} סטים · מנוחה {item.rest_seconds} שניות בין הסטים</div>
            <table aria-label={`סטים מתוכננים: ${exercise?.name || "תרגיל בארכיון"}`} style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", marginBlock: 12 }}>
              <thead><tr><th scope="col" style={{ ...setCell, ...muted, width: "20%" }}>סט</th><th scope="col" style={{ ...setCell, ...muted }}>ק״ג{exercise?.load_mode === "assisted" ? " סיוע" : ""}{exercise?.weight_basis === "per_hand" ? " לכל יד" : ""}</th><th scope="col" style={{ ...setCell, ...muted }}>חזרות{exercise?.reps_basis === "per_side" ? " לכל צד" : ""}</th></tr></thead>
              <tbody>{item.target_sets.map((target, index) => <tr key={index}><th scope="row" style={{ ...setCell, color: "#8ff0ce" }}>{index + 1}</th><td style={setCell}><bdi>{workoutLoadLabel(target.load_kg, exercise?.load_mode)}</bdi></td><td style={setCell}><bdi dir="ltr">{targetReps(target)}</bdi></td></tr>)}</tbody>
            </table>
            <div style={muted}>פעם קודמת: {prior?.length ? `${prior[0].performed_on} · ${prior.map((set) => `${set.load_kg ?? "משקל גוף"} × ${set.reps}`).join(" · ")}` : "אין תיעוד"}</div>
            <button style={{ ...quiet, marginTop: 10 }} onClick={() => editTemplate(selected, selectedItems.indexOf(item))}>ערוך סטים</button>
            {exercise && !exercise.archived_at && <button style={{ ...quiet, marginTop: 10 }} onClick={() => setExerciseEditor({ ...exercise, equipment: exercise.equipment || "", notes: exercise.notes || "", current: exercise })}>ערוך תרגיל: {exercise.name}</button>}
          </div>;
        }} /> : <div style={{ ...card, color: "#8a9994" }}>אין תכנית עדיין. צור אימון ראשון והוסף תרגילים.</div>}
      <button style={quiet} onClick={() => setExerciseEditor(blankExercise())}>+ תרגיל אישי</button>
    </>}

    {view === "session" && data.detail && <WorkoutSession key={data.detail.session.id} data={data} busy={busy} run={run} onConfirm={onConfirm} onBack={() => setView(data.detail.session.status === "completed" ? "history" : "plan")}
      onFinish={async (partial) => { const result = await run(() => data.finishSession(data.detail.session, partial), "האימון נשמר"); if (result && !result.error) { localStorage.removeItem(`workout-timer:${data.userId}:${data.detail.session.id}`); setView("history"); } else return "סיום האימון נכשל. נסה שוב."; }} />}

    {view === "swimming" && <SwimmingSession key={`${swimDetail?.session.id || "new"}-${swimEditorKey}`} detail={swimDetail} userId={data.userId}
      onSave={data.saveSwim} onFindExisting={data.findSwimOnDate} onOpenExisting={openSession} onReload={openSession} onConfirm={onConfirm}
      onBack={() => setView(swimDetail ? "history" : "plan")} onSaved={() => { setMessage("אימון השחייה נשמר"); setView("history"); }} />}

    {view === "walking" && <WalkingSession userId={data.userId} onSave={data.saveWalk}
      onBack={() => setView("plan")} onSaved={() => { setMessage("ההליכה נשמרה"); setView("history"); }} />}
    {view === "walking-detail" && data.detail && <WalkingDetails detail={data.detail} onBack={() => setView("history")} />}

    {view === "history" && <>
      <label style={{ ...muted, display: "flex", gap: 8, alignItems: "center", minHeight: 44 }}><input type="checkbox" checked={includeCancelled} onChange={(e) => setIncludeCancelled(e.target.checked)} />הצג גם אימונים מבוטלים</label>
      <button style={quiet} onClick={() => setView("plan")}>+ אימון בתאריך קודם</button>
      {data.history.length === 0 && <div style={{ ...card, color: "#8a9994" }}>אין אימונים שהושלמו עדיין.</div>}
      {data.history.map((session) => <button key={session.id} style={{ ...card, color: "#f4f7f6", textAlign: "right", minHeight: 66, font: "700 15px Heebo, sans-serif", cursor: "pointer" }} onClick={() => openSession(session.id)}>
        {session.template_name} <span style={muted}>· {session.performed_on} {session.status === "cancelled" ? "· מבוטל" : session.partial ? "· אימון חלקי" : ""}</span>
        {session.kind === "strength" && <div style={muted}>
          {session.setCounts?.target_positions_recorded ?? 0} מתוך {session.setCounts?.targets ?? 0} סטי יעד
          {" · "}{session.setCounts?.additional_sets ?? 0} נוספים
          <br />{session.setCounts?.work_sets ?? 0} עבודה · {session.setCounts?.warmup_sets ?? 0} חימום
        </div>}
        {session.kind === "swimming" && <div style={{ ...muted, marginTop: 5 }}>{swimLabel(session.swim)}{session.swim?.stroke ? ` · ${SWIM_STROKES[session.swim.stroke]}` : ""}</div>}
        {session.kind === "walking" && <div style={{ ...muted, marginTop: 5 }}>{walkLabel(session.walk)}</div>}
      </button>)}
      {data.hasMore && <button style={quiet} onClick={async () => { const r = await data.loadHistory(page + 1, includeCancelled); if (!r.error && r.data !== null) setPage(page + 1); else if (r.error) setMessage("טעינת ההיסטוריה נכשלה."); }}>טען אימונים נוספים</button>}
    </>}

    {view === "progress" && <>
      <div style={{ display: "flex", gap: 8 }}>{[["strength", "כוח"], ["swimming", "שחייה"]].map(([kind, label]) => <button key={kind} style={progressKind === kind ? button : quiet} aria-pressed={progressKind === kind} onClick={() => setProgressKind(kind)}>{label}</button>)}</div>
      {progressKind === "swimming" && <>
        <div style={{ display: "flex", gap: 6 }}>{[["month", "חודש"], ["quarter", "3 חודשים"], ["year", "שנה"]].map(([key, label]) => <button key={key} style={range === key ? button : quiet} aria-pressed={range === key} onClick={() => setRange(key)}>{label}</button>)}</div>
        {swimProgressLoading ? <div role="status" style={muted}>טוען נתוני שחייה…</div> : swimProgressError ? <div role="alert" style={{ ...card, color: "#fb8b91" }}>טעינת נתוני השחייה נכשלה. החלף תקופה כדי לנסות שוב.</div> : <SwimmingProgress sessions={data.swimProgress} onOpen={openSession} />}
      </>}
      {progressKind === "strength" && <>
      <div style={card}>
        <label style={muted}>תרגיל<select value={progressExercise} onChange={(event) => setProgressExercise(event.target.value)} style={input}>{data.exercises.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label style={{ ...muted, display: "block", marginTop: 10 }}>אימון<select value={progressTemplate} onChange={(event) => setProgressTemplate(event.target.value)} style={input}><option value="">כל האימונים</option>{strengthTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>{[["month", "חודש"], ["quarter", "3 חודשים"], ["year", "שנה"]].map(([key, label]) => <button key={key} style={range === key ? button : quiet} aria-pressed={range === key} onClick={() => setRange(key)}>{label}</button>)}</div>
      </div>
      <div style={card}>
        <strong>ביצועים בתקופה שנבחרה</strong>
        {points.length === 0 ? <p style={muted}>אין סטים מתועדים בטווח הזה.</p> : <>
          <div style={{ marginTop: 8, ...muted }}>{points.length} ביצועים · עומס וחזרות מוצגים יחד</div>
          {peak && <div style={{ marginTop: 9 }}>עומס מרבי בתקופה שנבחרה: <strong>{peak.load_kg} ק״ג × {peak.reps}</strong></div>}
          {loads.length > 0 && <label style={{ ...muted, display: "block", marginTop: 9 }}>חזרות מרביות באותו עומס<select style={input} value={chosenLoad} onChange={(event) => setProgressLoad(event.target.value)}>{loads.map((load) => <option key={load} value={load}>{load === "bodyweight" ? "משקל גוף" : `${load} ק״ג`}</option>)}</select><strong style={{ color: "#f4f7f6" }}>{bestReps?.reps || "—"} חזרות בתקופה שנבחרה</strong></label>}
          {points.some((point) => point.volume != null) && <svg viewBox={`0 0 ${Math.max(280, points.length * 44)} 130`} role="img" aria-label="גרף נפח אימון חיצוני לפי תאריך" style={{ width: "100%", height: 130, marginTop: 14 }}>
            {points.map((point, index) => point.volume == null ? null : <g key={`${point.sessionId}-${index}`}><rect x={index * 44 + 8} y={112 - 100 * point.volume / maxVolume} width="25" height={100 * point.volume / maxVolume} rx="4" fill="#39e6b2" /><text x={index * 44 + 20} y="125" textAnchor="middle" fill="#8a9994" fontSize="9">{point.date.slice(5)}</text></g>)}
          </svg>}
          <div aria-label="נתוני ביצועים" style={{ marginTop: 10 }}>{points.map((point, index) => <button key={`${point.sessionId}-${index}`} onClick={() => openSession(point.sessionId)} style={{ ...quiet, display: "block", textAlign: "right", width: "100%", marginTop: 6 }}>
            {point.date} · {point.template} · {point.heaviest ? `${point.heaviest.load_kg == null ? "משקל גוף" : `${point.heaviest.load_kg} ק״ג`} × ${point.heaviest.reps}` : "ללא סט עבודה"}{point.volume != null ? ` · נפח ${point.volume}` : ""}
          </button>)}</div>
    </>}
      </div>
      </>}
      <div style={card}>
        <strong>עקביות השבוע · מיום ראשון</strong>
        {data.consistencyError && <div role="alert" style={muted}>טעינת הסיכום נכשלה. <button style={quiet} onClick={data.loadConsistency}>נסה שוב</button></div>}
        <div dir="ltr" style={{ fontSize: 24, fontWeight: 900, color: "#39e6b2", textAlign: "right" }}>{data.consistency?.sessions ?? "—"} / {data.weeklyGoal}</div>
        {data.consistency && <>
          <div style={muted}>{data.consistency.workout_days} ימי אימון · {data.consistency.partial_sessions} אימונים חלקיים</div>
          <div style={{ ...muted, marginTop: 5 }}>{data.consistency.strength.sessions} כוח · {data.consistency.swimming.sessions} שחייה · {data.consistency.walking?.sessions ?? 0} הליכה</div>
          {data.consistency.strength.sessions > 0 && <div style={muted}>
            {data.consistency.strength.target_positions_recorded} מתוך {data.consistency.strength.target_sets} סטי יעד
            {" · "}{data.consistency.strength.additional_sets} נוספים
            <br />{data.consistency.strength.work_sets} עבודה · {data.consistency.strength.warmup_sets} חימום
          </div>}
        </>}
        <details><summary>עריכת יעד שבועי</summary>
        <label style={{ ...muted, display: "block", marginTop: 10 }}>יעד אימונים שבועי<input style={{ ...input, maxWidth: 110 }} type="number" inputMode="numeric" min="1" max="14" value={weeklyDraft} onChange={(event) => setWeeklyDraft(event.target.value)} /></label>
        <button style={{ ...quiet, marginTop: 7 }} onClick={() => { const goal = Number(weeklyDraft); if (Number.isInteger(goal) && goal >= 1 && goal <= 14) run(() => data.setWeeklyGoal(goal), "היעד נשמר"); else setMessage("בחר יעד בין 1 ל־14."); }}>שמור יעד</button></details>
      </div>
    </>}

    {exerciseEditor && <div data-workout-editor onKeyDown={closeEditor} role="dialog" aria-modal="true" aria-label="עריכת תרגיל" style={{ ...card, position: "fixed", inset: "8% max(12px, calc((100vw - 456px)/2)) 8%", zIndex: 50, overflowY: "auto", boxShadow: "0 0 0 100vmax rgba(0,0,0,.7)" }}>
      <h2 style={{ marginTop: 0 }}>{exerciseEditor.current ? "עריכת תרגיל" : "תרגיל חדש"}</h2>
      {message && <div role="status" style={{ color: "#fb8b91" }}>{message}</div>}
      <WorkoutExerciseFields value={exerciseEditor} onChange={(patch) => setExerciseEditor((old) => ({ ...old, ...patch }))} />
      <div style={{ display: "flex", gap: 8 }}><button style={button} disabled={busy} onClick={saveExercise}>שמור</button><button style={quiet} onClick={() => setExerciseEditor(null)}>סגור</button></div>
      {exerciseEditor.current && <button style={{ ...quiet, color: "#fb8b91", marginTop: 16 }} onClick={() => onConfirm({ title: "העברת תרגיל לארכיון", body: "התיעוד הקודם יישאר זמין בהיסטוריה.", confirmLabel: "העבר לארכיון", onConfirm: async () => { const result = await data.archiveExercise(exerciseEditor.current); if (!result.error) setExerciseEditor(null); return result.error ? "הפעולה נכשלה" : ""; } })}>העבר לארכיון</button>}
    </div>}

    {templateEditor && <div data-workout-editor onKeyDown={closeEditor} role="dialog" aria-modal="true" aria-label={templateEditor.focusIndex != null ? "עריכת סטים" : "עריכת אימון"} style={{ ...card, position: "fixed", inset: "5% max(12px, calc((100vw - 456px)/2)) 5%", zIndex: 50, overflowY: "auto", boxShadow: "0 0 0 100vmax rgba(0,0,0,.7)" }}>
      <h2 style={{ marginTop: 0 }}>{templateEditor.focusIndex != null ? "עריכת סטים" : templateEditor.current ? "עריכת אימון" : "אימון חדש"}</h2>
      {message && <div role="status" style={{ color: "#fb8b91" }}>{message}</div>}
      <div hidden={templateEditor.focusIndex != null}>
      <label style={muted}>שם האימון<input style={input} value={templateEditor.name} onChange={(event) => setTemplateEditor((old) => ({ ...old, name: event.target.value }))} placeholder="למשל A — פלג גוף עליון" /></label>
      <label style={{ ...muted, display: "block", marginTop: 10 }}>יום מועדף<select style={input} value={templateEditor.preferred_day ?? ""} onChange={(event) => setTemplateEditor((old) => ({ ...old, preferred_day: event.target.value === "" ? null : Number(event.target.value) }))}><option value="">ללא יום קבוע</option>{["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"].map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
      </div>
      {templateEditor.items.map((item, index) => {
        if (templateEditor.focusIndex != null && templateEditor.focusIndex !== index) return null;
        const exercise = data.exercises.find((entry) => entry.id === item.exercise_id);
        return <div key={`${item.exercise_id}-${index}`} style={{ ...card, marginTop: 10, padding: 12 }}>
        <strong>{exercise?.name || "תרגיל בארכיון"}</strong>
        <div style={muted}>{exercise?.load_mode === "bodyweight" ? "משקל גוף · אפשר להשאיר את המשקל ריק" : exercise?.load_mode === "assisted" ? "המשקל מציין את הסיוע בק״ג" : "משקל בק״ג"}{exercise?.weight_basis === "per_hand" ? " · לכל יד" : ""}{exercise?.reps_basis === "per_side" ? " · חזרות לכל צד" : ""}</div>
        {templateEditor.focusIndex == null && <div style={{ display: "flex", gap: 6, marginTop: 6 }}><button aria-label={`העבר את ${exercise?.name || "התרגיל"} למעלה`} style={quiet} disabled={index === 0} onClick={() => setTemplateEditor((old) => { const items = [...old.items]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; return { ...old, items }; })}>↑</button><button aria-label={`העבר את ${exercise?.name || "התרגיל"} למטה`} style={quiet} disabled={index === templateEditor.items.length - 1} onClick={() => setTemplateEditor((old) => { const items = [...old.items]; [items[index + 1], items[index]] = [items[index], items[index + 1]]; return { ...old, items }; })}>↓</button><button style={quiet} onClick={() => setTemplateEditor((old) => ({ ...old, items: old.items.filter((_, i) => i !== index) }))}>הסר</button></div>}
        {item.target_sets.map((target, targetIndex) => {
          const range = target.reps_range ?? (target.reps_min !== target.reps_max);
          return <fieldset key={targetIndex} style={{ border: "1px solid #27302c", borderRadius: 12, padding: 10, margin: "12px 0 0", minWidth: 0 }}>
            <legend style={{ color: "#8ff0ce", fontWeight: 700 }}>סט {targetIndex + 1}</legend>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
              <label style={muted}>ק״ג<input dir="ltr" style={input} type="number" inputMode="decimal" min="0" step="any" placeholder={workoutLoadLabel(null, exercise?.load_mode)} value={target.load_kg ?? ""} onChange={(event) => updateTarget(index, targetIndex, { load_kg: event.target.value === "" ? null : Number(event.target.value) })} /></label>
              <label style={muted}>{range ? "חזרות מ־" : "חזרות"}<input dir="ltr" style={input} type="number" inputMode="numeric" min="1" step="1" value={target.reps_min ?? ""} onChange={(event) => updateTarget(index, targetIndex, { reps_min: Number(event.target.value), ...(!range ? { reps_max: Number(event.target.value) } : {}) })} /></label>
              {range && <label style={{ ...muted, gridColumn: 2 }}>חזרות עד<input dir="ltr" style={input} type="number" inputMode="numeric" min={target.reps_min || 1} step="1" value={target.reps_max ?? ""} onChange={(event) => updateTarget(index, targetIndex, { reps_max: Number(event.target.value) })} /></label>}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 7 }}>
              <label style={{ ...muted, display: "flex", alignItems: "center", gap: 5, minHeight: 44 }}><input type="checkbox" checked={range} onChange={(event) => updateTarget(index, targetIndex, { reps_range: event.target.checked, ...(!event.target.checked ? { reps_max: target.reps_min } : {}) })} />טווח חזרות</label>
              <button style={{ ...quiet, paddingInline: 8 }} disabled={item.target_sets.length === 1} aria-label={`הסר סט ${targetIndex + 1}`} onClick={() => updateItem(index, { target_sets: item.target_sets.filter((_, i) => i !== targetIndex) })}>הסר</button>
            </div>
          </fieldset>;
        })}
        <button style={{ ...quiet, marginTop: 7, width: "100%" }} disabled={item.target_sets.length >= 20} onClick={() => updateItem(index, { target_sets: [...item.target_sets, ...defaultTargets()] })}>+ הוסף סט</button>
        <label style={{ ...muted, display: "block", marginTop: 7 }}>מנוחה בשניות<input dir="ltr" style={input} type="number" inputMode="numeric" min="0" max="3600" value={item.rest_seconds} onChange={(event) => updateItem(index, { rest_seconds: Number(event.target.value) })} /></label>
      </div>;
      })}
      {templateEditor.focusIndex == null && <label style={{ ...muted, display: "block", marginTop: 12 }}>הוסף תרגיל קיים<select style={input} value="" onChange={(event) => { if (event.target.value) setTemplateEditor((old) => ({ ...old, items: [...old.items, { exercise_id: event.target.value, target_sets: defaultTargets(), rest_seconds: 60, notes: "" }] })); }}><option value="">בחר תרגיל</option>{data.exercises.filter((exercise) => !exercise.archived_at).map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}</select></label>}
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}><button style={button} disabled={busy} onClick={saveTemplate}>{templateEditor.focusIndex != null ? "שמור סטים" : "שמור אימון"}</button><button style={quiet} onClick={() => setTemplateEditor(null)}>סגור</button></div>
      {templateEditor.current && templateEditor.focusIndex == null && <button style={{ ...quiet, color: "#fb8b91", marginTop: 16 }} onClick={() => onConfirm({ title: "העברת אימון לארכיון", body: "האימונים שבוצעו יישארו בהיסטוריה.", confirmLabel: "העבר לארכיון", onConfirm: async () => { const result = await data.archiveTemplate(templateEditor.current); if (!result.error) { setTemplateEditor(null); setTemplateId(""); } return result.error ? "הפעולה נכשלה" : ""; } })}>העבר לארכיון</button>}
    </div>}
  </div>;
}
